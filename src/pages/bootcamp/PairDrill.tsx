import { useMemo, useRef, useState } from 'react'
import { PinyinText } from '../../components/PinyinText'
import { PlayButton } from '../../components/PlayButton'
import { playSyllable } from '../../lib/audio'
import { parseSyl } from '../../lib/pinyin'
import { creditSince, pick, sleep, useAutoplay, useAvailable, withTones } from './shared'

const TONES = [1, 2, 3, 4]

async function playPair(a: string, b: string) {
  await playSyllable(a)
  await sleep(200)
  await playSyllable(b)
}

export default function PairDrill() {
  const avail = useAvailable()
  const pool = useMemo(() => (avail ? withTones(avail, TONES) : []), [avail])
  const [q, setQ] = useState<{ a: string; b: string } | null>(null)
  const [guess, setGuess] = useState<string | null>(null)
  const [score, setScore] = useState({ ok: 0, n: 0 })
  const t0 = useRef(0)
  const replay = useAutoplay(q, (x) => playPair(x.a, x.b))

  const target = q ? `${parseSyl(q.a).tone}-${parseSyl(q.b).tone}` : ''

  const next = () => {
    if (!pool.length) return
    t0.current = Date.now()
    setGuess(null)
    setQ({ a: pick(pool), b: pick(pool) })
  }
  const choose = (k: string) => {
    if (!q || guess !== null) return
    setGuess(k)
    setScore((s) => ({ ok: s.ok + (k === target ? 1 : 0), n: s.n + 1 }))
    creditSince(t0.current)
  }

  if (!q) {
    return (
      <section className="card stack center">
        <h2>Tone pairs</h2>
        <p>You will hear two syllables back to back. Tap the tones you heard, first then second.</p>
        <button type="button" className="btn btn-primary btn-block" onClick={next} disabled={!pool.length}>
          {avail ? 'Start' : 'Loading audio…'}
        </button>
      </section>
    )
  }

  return (
    <section className="card stack">
      <p className="small muted">Score {score.ok}/{score.n}</p>
      <div className="center">
        <PlayButton size="lg" label="Replay" onPlay={replay} />
      </div>
      <div className="bc-grid4">
        {TONES.flatMap((a) =>
          TONES.map((b) => {
            const k = `${a}-${b}`
            const state = guess === null ? '' : k === target ? 'correct' : k === guess ? 'wrong' : ''
            return (
              <button key={k} type="button" className={`choice bc-tile ${state}`.trim()} onClick={() => choose(k)}>
                <span className={`tone-${a}`}>{a}</span>–<span className={`tone-${b}`}>{b}</span>
              </button>
            )
          }),
        )}
      </div>
      {guess !== null && (
        <>
          <p className={`feedback ${guess === target ? 'ok' : 'bad'}`}>
            {guess === target ? 'Correct!' : 'Not quite.'} The pair was <PinyinText pinyin={`${q.a} ${q.b}`} size="lg" />
          </p>
          <button type="button" className="btn btn-primary btn-block" autoFocus onClick={next}>
            Next
          </button>
        </>
      )}
    </section>
  )
}
