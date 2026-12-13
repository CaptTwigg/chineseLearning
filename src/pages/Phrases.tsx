import { pinyin } from 'pinyin-pro'
import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { PinyinText } from '../components/PinyinText'
import { PlayButton } from '../components/PlayButton'
import { AiError, aiConfigured, chat, parseJson } from '../lib/ai'
import { playItem } from '../lib/audio'
import { update, useDb } from '../lib/db'
import { isValidSyllable, parseInput, parseSyl } from '../lib/pinyin'
import type { Item } from '../types'

type Tab = 'ai' | 'paste' | 'type'

const TABS: { id: Tab; label: string }[] = [
  { id: 'ai', label: 'Ask AI' },
  { id: 'paste', label: 'Paste characters' },
  { id: 'type', label: 'Type pinyin' },
]

/** What a user is about to save: pinyin and English are shown; hanzi is only kept for audio. */
interface Draft {
  hanzi: string
  pinyin: string
  en: string
  note?: string
}

const SYSTEM_PROMPT = `You translate English into natural, simple Mainland Mandarin (Putonghua) that a complete beginner can say to their partner's family.
Use everyday wording a native speaker would actually use in that situation, short sentences, and common vocabulary.
Reply with ONLY a JSON object of this shape:
{"hanzi": "the Mandarin in simplified characters", "pinyin": "tone-number pinyin, space-separated syllables, ü written as v, 5 for neutral tone, citation tones (no tone sandhi)", "en": "the English meaning, cleaned up", "note": "one short usage note for a beginner, or empty string"}`

const HANZI_RE = /[\u3400-\u9fff\uf900-\ufaff]/g

/** Strip any Chinese characters from model text so they never reach the learner. */
const stripHanzi = (s: string) => s.replace(HANZI_RE, '')

/** Recompute tone-number pinyin from characters with pinyin-pro (more reliable than a model's pinyin). */
function hanziToPinyin(text: string): string {
  const tokens = pinyin(text, { toneType: 'num', type: 'array', v: true, toneSandhi: false }) as string[]
  return tokens
    .map((t) => t.toLowerCase().replace(/0$/, '5'))
    .filter((t) => /^[a-zv]+[0-5]$/.test(t))
    .join(' ')
}

function toItem(d: Draft): Item {
  const kind: Item['kind'] = d.pinyin.split(' ').length === 1 ? 'word' : 'phrase'
  return { id: `mine-${Date.now().toString(36)}`, topic: 'mine', kind, hanzi: d.hanzi, pinyin: d.pinyin, en: d.en, note: d.note || undefined, custom: true }
}

function DraftPreview({ draft, onSave, onDiscard }: { draft: Draft; onSave: () => void; onDiscard: () => void }) {
  return (
    <section className="card" aria-label="Preview">
      <PinyinText pinyin={draft.pinyin} hanzi={draft.hanzi} sandhi size="lg" />
      <p style={{ margin: '0.4rem 0' }}>{draft.en}</p>
      {draft.note ? <p className="small muted">{draft.note}</p> : null}
      <div className="row" style={{ marginTop: '0.6rem' }}>
        <PlayButton label="Play" onPlay={() => playItem(toItem(draft)).catch(() => {})} />
        <span className="spacer" />
        <button type="button" onClick={onDiscard}>
          Discard
        </button>
        <button type="button" className="btn-primary" onClick={onSave}>
          Save
        </button>
      </div>
    </section>
  )
}

function AiTab({ onSaved }: { onSaved: (en: string) => void }) {
  const ids = useId()
  const [configured, setConfigured] = useState<boolean | null>(null)
  const [english, setEnglish] = useState('')
  const [context, setContext] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)

  useEffect(() => {
    void aiConfigured().then(setConfigured)
  }, [])

  async function translate() {
    setBusy(true)
    setErr('')
    setDraft(null)
    try {
      const prompt = `English: ${english.trim()}${context.trim() ? `\nContext: ${context.trim()}` : ''}`
      const reply = await chat(
        [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: prompt },
        ],
        { json: true, maxTokens: 200, temperature: 0.3 },
      )
      const parsed = parseJson<{ hanzi?: string; en?: string; note?: string }>(reply)
      const hanzi = (parsed.hanzi ?? '').trim()
      const py = hanzi ? hanziToPinyin(hanzi) : ''
      if (!py) throw new AiError("The AI reply didn't include usable Mandarin. Try rephrasing.")
      setDraft({
        hanzi,
        pinyin: py,
        en: stripHanzi(parsed.en ?? '').trim() || english.trim(),
        note: stripHanzi(parsed.note ?? '').trim() || undefined,
      })
    } catch (e) {
      setErr(e instanceof AiError ? e.message : 'Could not get a translation. Check your connection and AI key in Settings.')
    } finally {
      setBusy(false)
    }
  }

  if (configured === false) {
    return (
      <p className="muted">
        Add an AI API key in <Link to="/settings">Settings</Link> to translate English into Mandarin for you.
      </p>
    )
  }
  if (configured === null) return null

  return (
    <div className="stack">
      <div className="field">
        <label htmlFor={`${ids}-en`}>What do you want to say?</label>
        <input id={`${ids}-en`} value={english} placeholder="Thank you for the meal, auntie" onChange={(e) => setEnglish(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor={`${ids}-ctx`}>Context (optional)</label>
        <input id={`${ids}-ctx`} value={context} placeholder="Said to my partner's aunt after dinner" onChange={(e) => setContext(e.target.value)} />
      </div>
      <button type="button" className="btn-block" disabled={busy || !english.trim()} onClick={() => void translate()}>
        {busy ? 'Translating…' : 'Translate'}
      </button>
      {err ? <p className="bad small">{err}</p> : null}
      {draft ? (
        <DraftPreview
          draft={draft}
          onDiscard={() => setDraft(null)}
          onSave={() => {
            void update('myPhrases', (list) => [...list, toItem(draft)])
            setDraft(null)
            setEnglish('')
            setContext('')
            onSaved(draft.en)
          }}
        />
      ) : null}
    </div>
  )
}

function PasteTab({ onSaved }: { onSaved: (en: string) => void }) {
  const ids = useId()
  const [text, setText] = useState('')
  const [en, setEn] = useState('')
  const py = hanziToPinyin(text)
  const draft: Draft = { hanzi: text.trim(), pinyin: py, en: en.trim() }
  const canSave = !!py && !!en.trim()

  return (
    <div className="stack">
      <div className="field">
        <label htmlFor={`${ids}-text`}>Characters (paste from WeChat or elsewhere)</label>
        <textarea id={`${ids}-text`} rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor={`${ids}-en`}>English meaning</label>
        <input id={`${ids}-en`} value={en} placeholder="Good night, sleep well" onChange={(e) => setEn(e.target.value)} />
      </div>
      {py ? (
        <div className="card">
          <PinyinText pinyin={py} hanzi={text.trim()} sandhi size="lg" />
        </div>
      ) : null}
      <button
        type="button"
        className="btn-primary btn-block"
        disabled={!canSave}
        onClick={() => {
          void update('myPhrases', (list) => [...list, toItem(draft)])
          setText('')
          setEn('')
          onSaved(draft.en)
        }}
      >
        Save phrase
      </button>
    </div>
  )
}

function TypeTab({ onSaved }: { onSaved: (en: string) => void }) {
  const ids = useId()
  const [input, setInput] = useState('')
  const [en, setEn] = useState('')
  const syls = parseInput(input)
  const bad = syls.filter((s) => !isValidSyllable(parseSyl(s).base))
  const canSave = syls.length > 0 && bad.length === 0 && !!en.trim()

  return (
    <div className="stack">
      <div className="field">
        <label htmlFor={`${ids}-py`}>Pinyin with tone numbers</label>
        <input id={`${ids}-py`} value={input} placeholder="xie4 xie5 a1 yi2" onChange={(e) => setInput(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
      </div>
      <div className="field">
        <label htmlFor={`${ids}-en`}>English meaning</label>
        <input id={`${ids}-en`} value={en} placeholder="Thank you, auntie" onChange={(e) => setEn(e.target.value)} />
      </div>
      {syls.length > 0 ? (
        <div className="card">
          <PinyinText pinyin={syls.join(' ')} size="lg" />
          {bad.length ? <p className="bad small">Not a known pinyin syllable: {bad.join(', ')}</p> : null}
        </div>
      ) : null}
      <button
        type="button"
        className="btn-primary btn-block"
        disabled={!canSave}
        onClick={() => {
          void update('myPhrases', (list) => [...list, toItem({ hanzi: '', pinyin: syls.join(' '), en: en.trim() })])
          setInput('')
          setEn('')
          onSaved(en.trim())
        }}
      >
        Save phrase
      </button>
    </div>
  )
}

export default function Phrases() {
  const [myPhrases] = useDb('myPhrases')
  const [tab, setTab] = useState<Tab>('ai')
  const [flash, setFlash] = useState('')
  const mine = myPhrases ?? []

  return (
    <div>
      <div className="topbar">
        <h1>My phrases</h1>
      </div>
      <p className="small muted">Add things you want to learn, like what your partner&apos;s family says. They join your practice automatically.</p>

      <div className="tabs" role="group" aria-label="How to add a phrase">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={t.id === tab ? 'active' : ''} aria-pressed={t.id === tab} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'ai' ? <AiTab onSaved={setFlash} /> : null}
      {tab === 'paste' ? <PasteTab onSaved={setFlash} /> : null}
      {tab === 'type' ? <TypeTab onSaved={setFlash} /> : null}

      {flash ? (
        <p className="feedback ok" role="status">
          Saved “{flash}”. <Link to="/practice?topics=mine">Practise my phrases</Link>
        </p>
      ) : null}

      <h2 style={{ fontSize: '1.1rem', marginTop: '1.5rem' }}>Saved ({mine.length})</h2>
      {mine.length === 0 ? <p className="muted">Nothing saved yet. Add your first phrase above.</p> : null}
      {mine.length > 0 ? (
        <Link to="/practice?topics=mine" className="btn-primary btn-block" style={{ display: 'block', textAlign: 'center', marginBottom: '0.6rem' }}>
          Practise my phrases
        </Link>
      ) : null}
      <div className="stack">
        {mine.map((it) => (
          <div key={it.id} className="card">
            <div className="row">
              <PinyinText pinyin={it.pinyin} hanzi={it.hanzi} sandhi size="md" />
              <span className="spacer" />
              <button type="button" className="play-btn play-md" aria-label={`Play: ${it.en}`} onClick={() => playItem(it).catch(() => {})}>
                ▶
              </button>
            </div>
            <div className="small">{it.en}</div>
            {it.note ? <div className="small muted">{it.note}</div> : null}
            <div className="row" style={{ marginTop: '0.4rem' }}>
              <span className="spacer" />
              <button
                type="button"
                className="small"
                onClick={() => {
                  if (confirm(`Delete “${it.en}”?`)) void update('myPhrases', (list) => list.filter((x) => x.id !== it.id))
                }}
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

