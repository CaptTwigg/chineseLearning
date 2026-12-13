import { useMemo, useRef, useState } from 'react'
import { PinyinText } from '../../components/PinyinText'
import { PlayButton } from '../../components/PlayButton'
import { ProgressBar } from '../../components/ProgressBar'
import { playSyllable } from '../../lib/audio'
import { parseSyl, TONE_NAMES } from '../../lib/pinyin'
import { creditSince, pick, ToneContour, useAutoplay, useAvailable, useKeys, withTones } from './shared'

const ROUND = 20

export default function ToneDrill() {
  const avail = useAvailable()
  const [neutral, setNeutral] = useState(false)
  const pool = useMemo(() => (avail ? withTones(avail, neutral ? [1, 2, 3, 4, 5] : [1, 2, 3, 4]) : []), [avail, neutral])
  const choices = neutral ? [1, 2, 3, 4, 5] : [1, 2, 3, 4]

  const [q, setQ] = useState<{ syl: string } | null>(null)
  const [answer, setAnswer] = useState<number | null>(null)
  const [log, setLog] = useState<{ tone: number; ok: boolean }[]>([])
  const t0 = useRef(0)
  const replay = useAutoplay(q, (x) => playSyllable(x.syl))

  const tone = q ? parseSyl(q.syl).tone : 0
  const score = log.filter((l) => l.ok).length

  const ask = () => {
    if (!pool.length) return
    t0.current = Date.now()
    setAnswer(null)
    setQ({ syl: pick(pool) })
  }
  const start = () => {
    setLog([])
    ask()
  }
  const next = () => {
    if (log.length >= ROUND) setQ(null)
    else ask()
  }
  const choose = (t: number) => {
    if (!q || answer !== null) return
    setAnswer(t)
    setLog((l) => [...l, { tone, ok: t === tone }])
    creditSince(t0.current)
  }

  useKeys((e, onButton) => {
    if (!q) return
    if (answer === null && (/^[1-4]$/.test(e.key) || (neutral && e.key === '5'))) {
      choose(Number(e.key))
      return
    }
    if (answer !== null && e.key === 'Enter' && !onButton) {
      e.preventDefault()
      next()
    } else if (e.key === 'r' || e.key === 'R' || (e.key === ' ' && !onButton)) {
      e.preventDefault()
      replay()
    }
  })

  if (!q && log.length === 0) {
    return (
      <section className="card stack center">
        <h2>Tone ID drill</h2>
        <p>Listen to one syllable and pick its tone. {ROUND} questions per round.</p>
        <p className="small muted">Keys: 1–4 to answer · R or Space to replay · Enter for next</p>
        <label className="row">
          <input type="checkbox" checked={neutral} onChange={(e) => setNeutral(e.target.checked)} /> Include neutral tone
        </label>
        <button type="button" className="btn btn-primary btn-block" onClick={start} disabled={!pool.length}>
          {avail ? 'Start round' : 'Loading audio…'}
        </button>
      </section>
    )
  }

  if (!q) {
    return (
      <section className="card stack center">
        <h2>Round complete</h2>
        <p className="big">
          {score} / {log.length}
        </p>
        {choices.map((t) => {
          const rows = log.filter((l) => l.tone === t)
          if (!rows.length) return null
          return (
            <p key={t} className={`tone-${t}`}>
              Tone {t} · {TONE_NAMES[t]}: {rows.filter((l) => l.ok).length}/{rows.length}
            </p>
          )
        })}
        <button type="button" className="btn btn-primary btn-block" onClick={start}>
          Another round
        </button>
      </section>
    )
  }

  return (
    <section className="card stack">
      <ProgressBar value={log.length / ROUND} label="Round progress" />
      <p className="small muted">
        Question {log.length + 1} of {ROUND} · score {score}
      </p>
      <div className="center">
        <PlayButton size="lg" label="Replay" onPlay={replay} />
      </div>
      {answer !== null && (
        <div className="center">
          <PinyinText pinyin={q.syl} size="xl" />
        </div>
      )}
      <div className="grid-2">
        {choices.map((t) => {
          const state = answer === null ? '' : t === tone ? 'correct' : t === answer ? 'wrong' : ''
          return (
            <button key={t} type="button" className={`choice bc-choice tone-${t} ${state}`.trim()} onClick={() => choose(t)}>
              <ToneContour tone={t} width={44} />
              <span>
                {t} · {TONE_NAMES[t]}
              </span>
            </button>
          )
        })}
      </div>
      {answer !== null && (
        <>
          <p className={`feedback ${answer === tone ? 'ok' : 'bad'}`}>
            {answer === tone ? 'Correct!' : `It was tone ${tone} (${TONE_NAMES[tone]}).`}
          </p>
          <button type="button" className="btn btn-primary btn-block" autoFocus onClick={next}>
            {log.length >= ROUND ? 'See results' : 'Next'} <span className="small">(Enter)</span>
          </button>
        </>
      )}
    </section>
  )
}
