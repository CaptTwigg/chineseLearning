import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { PinyinText } from '../components/PinyinText'
import { ITEMS } from '../data/topics'
import { aiConfigured, chat, parseJson, type ChatMsg } from '../lib/ai'
import { cloudAvailable, ensureLocalModel, isLocalModelCached, recognizeCloud, recognizeLocal, recordUtterance, textToSyllables } from '../lib/asr'
import { speak, stop } from '../lib/audio'
import { addPracticeSeconds, useDb } from '../lib/db'
import { parseInput } from '../lib/pinyin'
import type { Profile } from '../types'

interface Persona {
  id: string
  label: string
  address?: string
  who: string
}

const SCENES = [
  { id: 'door', label: 'Arriving at their home', prompt: 'The learner has just arrived at your home for a visit. Greet them at the door.' },
  { id: 'dinner', label: 'Family dinner', prompt: 'You are all eating dinner together. Offer food, ask if they like it.' },
  { id: 'call', label: 'Video call', prompt: 'You are on a video call. Ask how they are and what they did today.' },
  { id: 'holiday', label: 'Spring Festival', prompt: 'It is Chinese New Year. Exchange greetings and talk about the holiday.' },
  { id: 'free', label: 'Small talk', prompt: 'Chat casually about simple everyday things.' },
]

const DEFAULT_PERSONAS: Persona[] = [
  { id: 'mum', label: "Partner's mother", address: 'a1 yi2', who: "the learner's partner's mother, warm and a little fussy about whether they've eaten enough" },
  { id: 'dad', label: "Partner's father", address: 'shu1 shu5', who: "the learner's partner's father, friendly, likes asking about work" },
  { id: 'partner', label: 'Your partner', who: "the learner's partner, patient and encouraging" },
]

interface Turn {
  from: 'them' | 'me'
  hanzi: string // internal only (TTS / sandhi detection), never shown
  pinyin: string
  en?: string
  correction?: { pinyin: string; hanzi: string; why: string }
  suggestions?: { hanzi: string; en: string }[]
}

interface Reply {
  reply: string
  en: string
  correction?: { better: string; why: string } | null
  suggestions?: ({ zh: string; en: string } | string)[]
}

function personas(profile: Profile | undefined): Persona[] {
  const fromProfile: Persona[] = (profile?.members ?? [])
    .filter((m) => m.name || m.relation)
    .map((m, i) => ({
      id: `m${i}`,
      label: `${m.name || m.relation}${m.name && m.relation ? ` (${m.relation})` : ''}`,
      address: m.address,
      who: `${m.name ? m.name + ', ' : ''}the learner's partner's ${m.relation || 'relative'}`,
    }))
  return [...fromProfile, ...DEFAULT_PERSONAS]
}

/** Steer the model toward vocabulary the learner has met. */
function knownVocab(cardKeys: string[]): string {
  const ids = new Set(cardKeys.map((k) => k.split('|')[0]))
  const known = ITEMS.filter((i) => ids.has(i.id))
  const pool = (known.length >= 15 ? known : ITEMS.filter((i) => ['greetings', 'family', 'food'].includes(i.topic))).slice(0, 80)
  return pool.map((i) => i.hanzi).join('，')
}

const toPinyin = (hanzi: string) => textToSyllables(hanzi).join(' ')

function systemPrompt(p: Persona, scene: (typeof SCENES)[number], profile: Profile | undefined, vocab: string): string {
  const me = profile?.myName || 'the learner'
  const partner = profile?.partnerName ? ` Their partner is ${profile.partnerName}.` : ''
  return [
    `You are role-playing as ${p.who}, talking with ${me}, a complete beginner learning Mainland Mandarin by ear (they cannot read characters).${partner}`,
    `Scene: ${scene.prompt}`,
    `Rules: speak only simple Mandarin, at most 12 characters per reply, one short sentence or question. Prefer this vocabulary: ${vocab}. Be warm and natural, like real family. No English in "reply".`,
    'The learner writes either Chinese characters (from speech recognition) or tone-number pinyin like "ni3 hao3". Interpret it generously.',
    'If the learner made a clear mistake (wrong word, wrong tone in pinyin, unnatural phrasing), give ONE gentle correction; otherwise correction is null.',
    'Reply ONLY with JSON: {"reply": "<Chinese characters>", "en": "<English translation>", "correction": null | {"better": "<what they should have said, Chinese characters>", "why": "<max 15 English words>"}, "suggestions": [{"zh": "<short reply the learner could say next, Chinese characters>", "en": "<English>"}, {"zh": "...", "en": "..."}]}',
  ].join('\n')
}

export default function Chat() {
  const [profile] = useDb('profile')
  const [settings] = useDb('settings')
  const [cards] = useDb('cards')
  const [ready, setReady] = useState<boolean | null>(null)
  const [persona, setPersona] = useState<Persona | null>(null)
  const [scene, setScene] = useState(SCENES[0])
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [typed, setTyped] = useState('')
  const [listening, setListening] = useState(false)
  const [reveal, setReveal] = useState<Set<number>>(new Set())
  const history = useRef<ChatMsg[]>([])
  const rec = useRef<{ stop: () => void } | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  const list = useMemo(() => personas(profile), [profile])

  useEffect(() => {
    aiConfigured().then(setReady)
    const started = Date.now()
    return () => {
      stop()
      if ('speechSynthesis' in window) speechSynthesis.cancel()
      // Conversation time counts toward the daily goal (capped; idle reading time discounted).
      const sec = Math.min(600, (Date.now() - started) / 2000)
      if (sec > 5) void addPracticeSeconds(sec)
    }
  }, [])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [turns, busy])

  const send = async (userText: string | null) => {
    if (!persona) return
    setErr('')
    setBusy(true)
    if (userText) history.current.push({ role: 'user', content: userText })
    else history.current = [{ role: 'user', content: '(Start the conversation.)' }]
    try {
      const sys: ChatMsg = { role: 'system', content: systemPrompt(persona, scene, profile, knownVocab(Object.keys(cards ?? {}))) }
      const r = parseJson<Reply>(await chat([sys, ...history.current.slice(-10)], { json: true, maxTokens: 260 }))
      if (!r.reply) throw new Error('The AI reply was empty.')
      history.current.push({ role: 'assistant', content: r.reply })
      const turn: Turn = {
        from: 'them',
        hanzi: r.reply,
        pinyin: toPinyin(r.reply),
        en: r.en,
        suggestions: (r.suggestions ?? [])
          .map((s) => (typeof s === 'string' ? { zh: s, en: '' } : s))
          .filter((s) => s?.zh && toPinyin(s.zh))
          .slice(0, 3)
          .map((s) => ({ hanzi: s.zh, en: s.en ?? '' })),
      }
      setTurns((t) => {
        const copy = [...t]
        const last = copy[copy.length - 1]
        if (r.correction?.better && last?.from === 'me') {
          copy[copy.length - 1] = { ...last, correction: { hanzi: r.correction.better, pinyin: toPinyin(r.correction.better), why: r.correction.why } }
        }
        return [...copy, turn]
      })
      void speak(r.reply, 0.85)
    } catch (e) {
      if (userText) history.current.pop()
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const sayHanzi = (hanzi: string) => {
    setTurns((t) => [...t, { from: 'me', hanzi, pinyin: toPinyin(hanzi) }])
    void send(hanzi)
  }

  const sendTyped = () => {
    const syls = parseInput(typed)
    if (!syls.length) return
    setTurns((t) => [...t, { from: 'me', hanzi: '', pinyin: syls.join(' ') }])
    setTyped('')
    void send(syls.join(' '))
  }

  const listen = async () => {
    if (listening) {
      rec.current?.stop()
      return
    }
    setErr('')
    stop()
    try {
      const local = settings?.asrMode !== 'cloud' && (await isLocalModelCached())
      if (!local) {
        if (!cloudAvailable()) {
          setErr('Download the speech model in Settings, or type pinyin instead.')
          return
        }
        const c = recognizeCloud()
        rec.current = c
        setListening(true)
        const alts = await c.done
        if (alts[0] && toPinyin(alts[0])) sayHanzi(alts[0])
        else setErr('I didn’t catch that.')
      } else {
        setListening(true)
        const loading = ensureLocalModel()
        const h = await recordUtterance(10)
        rec.current = h
        const r = await h.done
        await loading
        const text = r.durationSec > 0.2 ? await recognizeLocal(r) : ''
        if (text && toPinyin(text)) sayHanzi(text)
        else setErr('I didn’t catch that.')
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      rec.current = null
      setListening(false)
    }
  }

  const reset = () => {
    stop()
    setPersona(null)
    setTurns([])
    setReveal(new Set())
    history.current = []
  }

  if (ready === false) {
    return (
      <div>
        <div className="topbar">
          <h1>Family chat</h1>
        </div>
        <section className="card">
          <p>Role-play with your partner’s family needs an AI key. Any OpenAI-compatible service works, and a cheap model like gpt-4o-mini costs a fraction of a cent per chat.</p>
          <Link className="btn btn-primary" to="/settings">
            Add a key in Settings
          </Link>
        </section>
      </div>
    )
  }

  if (!persona) {
    return (
      <div>
        <div className="topbar">
          <h1>Family chat</h1>
        </div>
        <section className="card">
          <h2>Scene</h2>
          <div className="row" style={{ flexWrap: 'wrap', gap: '0.4rem' }} role="group" aria-label="Scene">
            {SCENES.map((s) => (
              <button key={s.id} className={`small${scene.id === s.id ? ' btn-primary' : ''}`} aria-pressed={scene.id === s.id} onClick={() => setScene(s)}>
                {s.label}
              </button>
            ))}
          </div>
        </section>
        <section className="card">
          <h2>Who are you talking to?</h2>
          <div className="stack">
            {list.map((p) => (
              <button key={p.id} className="btn-block" style={{ textAlign: 'left' }} onClick={() => setPersona(p)}>
                {p.label} {p.address ? <PinyinText pinyin={p.address} size="sm" /> : null}
              </button>
            ))}
          </div>
          <p className="small muted">
            Add your partner’s family in <Link to="/settings">Settings</Link> to talk to them by name.
          </p>
        </section>
      </div>
    )
  }

  return (
    <div>
      <div className="topbar">
        <button aria-label="Change person or scene" onClick={reset}>
          ‹
        </button>
        <h1 style={{ fontSize: '1.1rem' }}>
          {persona.label} · <span className="muted">{scene.label}</span>
        </h1>
      </div>

      <div className="stack" aria-live="polite">
        {turns.length === 0 && !busy ? (
          <section className="card center">
            <p>They’ll speak first. Listen, then answer by voice, typed pinyin, or a suggestion.</p>
            <button className="btn-primary" onClick={() => void send(null)}>
              Start
            </button>
          </section>
        ) : null}
        {turns.map((t, i) => (
          <div
            key={i}
            className="card"
            style={{ marginLeft: t.from === 'me' ? '2rem' : 0, marginRight: t.from === 'them' ? '2rem' : 0, background: t.from === 'me' ? 'var(--surface-2)' : undefined }}
          >
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <div style={{ flex: 1 }}>
                <PinyinText pinyin={t.pinyin} hanzi={t.hanzi || undefined} sandhi size="lg" />
                {t.en ? (
                  reveal.has(i) ? (
                    <div className="small muted">{t.en}</div>
                  ) : (
                    <button className="small" onClick={() => setReveal((r) => new Set(r).add(i))}>
                      Show English
                    </button>
                  )
                ) : null}
              </div>
              {t.hanzi ? (
                <button aria-label="Play" className="small" onClick={() => void speak(t.hanzi, 0.85)}>
                  ▶
                </button>
              ) : null}
            </div>
            {t.correction ? (
              <div className="feedback bad small" style={{ marginTop: '0.5rem' }}>
                Better: <PinyinText pinyin={t.correction.pinyin} hanzi={t.correction.hanzi} sandhi />{' '}
                <button aria-label="Play correction" className="small" onClick={() => void speak(t.correction!.hanzi, 0.8)}>
                  ▶
                </button>
                <div>{t.correction.why}</div>
              </div>
            ) : null}
            {t.from === 'them' && i === turns.length - 1 && t.suggestions?.length ? (
              <div style={{ marginTop: '0.6rem' }}>
                <div className="small muted">You could say:</div>
                <div className="stack">
                  {t.suggestions.map((s, j) => (
                    <div key={j} className="row">
                      <button className="small" style={{ flex: 1, textAlign: 'left' }} disabled={busy} onClick={() => sayHanzi(s.hanzi)}>
                        <PinyinText pinyin={toPinyin(s.hanzi)} hanzi={s.hanzi} sandhi />{s.en ? <span className="muted"> — {s.en}</span> : null}
                      </button>
                      <button aria-label="Hear suggestion" className="small" onClick={() => void speak(s.hanzi, 0.8)}>
                        ▶
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ))}
        {busy ? <p className="muted center">…</p> : null}
        {err ? <p className="feedback bad">{err}</p> : null}
        <div ref={endRef} />
      </div>

      {turns.length > 0 ? (
        <section className="card" style={{ position: 'sticky', bottom: '4.5rem' }}>
          <button className="btn-primary btn-block" disabled={busy} onClick={() => void listen()} aria-pressed={listening}>
            {listening ? '■ Stop' : '🎙️ Answer by voice'}
          </button>
          <form
            className="row"
            style={{ marginTop: '0.5rem' }}
            onSubmit={(e) => {
              e.preventDefault()
              sendTyped()
            }}
          >
            <label htmlFor="chat-pinyin" className="sr-only">
              Answer in pinyin
            </label>
            <input id="chat-pinyin" style={{ flex: 1 }} placeholder="or type pinyin: wo3 chi1 bao3 le5" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} />
            <button type="submit" disabled={busy || !typed.trim()}>
              Send
            </button>
          </form>
        </section>
      ) : null}
    </div>
  )
}
