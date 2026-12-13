import { useEffect, useRef, useState } from 'react'
import { AiError, aiConfigured, chat } from '../../lib/ai'
import { ContourChart } from '../../components/ContourChart'
import { PinyinText } from '../../components/PinyinText'
import { numToMark, TONE_NAMES } from '../../lib/pinyin'
import { gradeFrom, review } from '../../lib/srs'
import type { Item } from '../../types'
import { Players, SandhiHint, useTimer } from './shared'
import { AsrGate, useSpeechAttempt, type Attempt } from './speech'

/** Per-syllable verdict combining recognition (sounds) and pitch (tones). */
export function verdicts(item: Item, a: Attempt) {
  return item.pinyin.split(' ').map((syl, i) => {
    const r = a.results[i]
    const p = a.pitch?.perSyllable[i]
    const sound = !!r && r.initialOk && r.finalOk
    // Pitch is the primary tone signal; recognition tone is the fallback when pitch can't judge.
    const tone = p && p.ok !== null ? p.ok : a.exact || !!r?.toneOk
    return { syl, sound, tone, initialOk: !!r?.initialOk, finalOk: !!r?.finalOk, guess: p?.guess ?? 0 }
  })
}

export function AttemptFeedback({ item, attempt, refTrack }: { item: Item; attempt: Attempt; refTrack: Parameters<typeof ContourChart>[0]['reference'] }) {
  if (attempt.error) return <p className="feedback bad">{attempt.error}</p>
  const v = verdicts(item, attempt)
  return (
    <div>
      <div className="row" style={{ flexWrap: 'wrap', gap: '0.75rem', justifyContent: 'center', margin: '0.75rem 0' }} aria-label="Per-syllable feedback">
        {v.map((s, i) => (
          <div key={i} className="center small" style={{ minWidth: '3.5rem' }}>
            <div className="pinyin-md" style={{ fontWeight: 600 }}>{numToMark(s.syl)}</div>
            <div className={s.sound ? 'ok' : 'bad'}>{s.sound ? '✓ sound' : !s.initialOk && !s.finalOk ? '✗ sound' : !s.initialOk ? '✗ start' : '✗ ending'}</div>
            <div className={s.tone ? 'ok' : 'bad'}>{s.tone ? '✓ tone' : '✗ tone'}</div>
            {s.guess && !s.tone ? <div className="muted">sounded {TONE_NAMES[s.guess]}</div> : null}
          </div>
        ))}
      </div>
      {attempt.pitch ? <p className="center small muted">Melody match: <strong>{attempt.pitch.overall}%</strong></p> : null}
      {attempt.you ? <ContourChart reference={refTrack} you={attempt.you} /> : null}
    </div>
  )
}

export function MicButton({ state, level, onStart, onStop }: { state: string; level: number; onStart: () => void; onStop: () => void }) {
  const recording = state === 'recording'
  return (
    <button
      className={`btn-primary btn-block${recording ? ' recording' : ''}`}
      onClick={recording ? onStop : onStart}
      disabled={state === 'analysing'}
      aria-pressed={recording}
      style={{ fontSize: '1.15rem', padding: '0.9rem', boxShadow: recording ? `0 0 0 ${2 + level * 10}px color-mix(in srgb, var(--accent) 30%, transparent)` : undefined }}
    >
      {state === 'analysing' ? 'Listening back…' : recording ? '■ Stop (or just pause)' : '🎙️ Tap and say it'}
    </button>
  )
}

/** One short, cheap AI pronunciation tip for the syllables that went wrong (on demand only). */
function AiTip({ item, v }: { item: Item; v: ReturnType<typeof verdicts> }) {
  const [ok, setOk] = useState(false)
  const [tip, setTip] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    aiConfigured().then(setOk)
  }, [])
  if (!ok) return null
  const ask = async () => {
    setBusy(true)
    const problems = v
      .filter((s) => !s.sound || !s.tone)
      .map((s) => `${numToMark(s.syl)}: ${[!s.initialOk && 'initial consonant', !s.finalOk && 'vowel/ending', !s.tone && `tone (target ${TONE_NAMES[Number(s.syl.slice(-1))]}${s.guess ? `, sounded ${TONE_NAMES[s.guess]}` : ''})`].filter(Boolean).join(', ')}`)
      .join('; ')
    try {
      setTip(
        await chat(
          [
            { role: 'system', content: 'You are a friendly Mandarin pronunciation coach for an English-speaking beginner. Give ONE concrete tip in at most 40 words, using English sound comparisons and mouth/pitch descriptions. Write pinyin only, never Chinese characters.' },
            { role: 'user', content: `Phrase: ${item.pinyin.split(' ').map(numToMark).join(' ')} ("${item.en}"). Problems: ${problems}` },
          ],
          { maxTokens: 90 },
        ),
      )
    } catch (e) {
      setTip(e instanceof AiError ? e.message : 'Could not get a tip right now.')
    } finally {
      setBusy(false)
    }
  }
  return tip ? (
    <p className="feedback small">💡 {tip}</p>
  ) : (
    <button className="small" disabled={busy} onClick={() => void ask()} style={{ marginTop: '0.5rem' }}>
      {busy ? 'Thinking…' : '💡 Get a tip'}
    </button>
  )
}

export default function SpeakExercise({ item, onDone }: { item: Item; onDone: (correct: boolean) => void }) {
  return (
    <AsrGate>
      <SpeakInner item={item} onDone={onDone} />
    </AsrGate>
  )
}

function SpeakInner({ item, onDone }: { item: Item; onDone: (correct: boolean) => void }) {
  const tick = useTimer()
  const { state, attempt, ref, level, start, stop } = useSpeechAttempt(item)
  const tries = useRef(0)
  const [graded, setGraded] = useState<boolean | null>(null)

  const v = attempt && !attempt.error ? verdicts(item, attempt) : null
  const allGood = !!v && v.every((s) => s.sound && s.tone)

  const finish = (correct: boolean) => {
    if (graded !== null) return onDone(graded)
    tick()
    setGraded(correct)
    review(item.id, 'speak', gradeFrom(correct, Math.max(1, tries.current)), v ? { tones: v.map((s) => ({ tone: Number(s.syl.slice(-1)), ok: s.tone })) } : undefined)
    onDone(correct)
  }

  const record = async () => {
    tries.current++
    await start()
  }

  return (
    <section className="card">
      <p className="center muted small">Listen, then say it</p>
      <div className="center">
        <PinyinText pinyin={item.pinyin} hanzi={item.hanzi} size="xl" sandhi />
        <p>{item.en}</p>
        <SandhiHint item={item} />
      </div>
      <Players item={item} />
      <div style={{ marginTop: '1rem' }}>
        <MicButton state={state} level={level} onStart={record} onStop={stop} />
      </div>
      {attempt ? <AttemptFeedback item={item} attempt={attempt} refTrack={ref} /> : null}
      {attempt && !attempt.error && !allGood && v ? <AiTip item={item} v={v} /> : null}
      {attempt && !attempt.error ? (
        <div className={`feedback ${allGood ? 'ok' : 'bad'}`}>
          <div>{allGood ? 'Sounds great!' : 'Close — listen again and retry, or move on.'}</div>
          <div className="row" style={{ marginTop: '0.5rem' }}>
            {allGood ? null : <button onClick={() => finish(false)}>Move on</button>}
            <span className="spacer" />
            {allGood ? (
              <button className="btn-primary" onClick={() => finish(true)} autoFocus>Next →</button>
            ) : (
              <button className="btn-primary" onClick={() => finish(true)} title="Speech recognition isn't perfect. Use this if you're confident.">I said it right</button>
            )}
          </div>
        </div>
      ) : (
        <div className="row" style={{ marginTop: '0.75rem' }}>
          <span className="spacer" />
          <button className="small" onClick={() => finish(false)}>Skip</button>
        </div>
      )}
    </section>
  )
}
