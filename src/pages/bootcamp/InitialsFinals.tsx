import { useMemo, useRef, useState } from 'react'
import { PlayButton } from '../../components/PlayButton'
import { playSyllable } from '../../lib/audio'
import { canonical, INITIALS, isValidSyllable, numToMark, SYLLABLES, splitInitial } from '../../lib/pinyin'
import { creditSince, pick, useAutoplay, useAvailable } from './shared'

interface Contrast {
  kind: 'initial' | 'final'
  a: string
  b: string
  tip: string
}

const CONTRASTS: Contrast[] = [
  { kind: 'initial', a: 'zh', b: 'z', tip: 'zh: tongue curled back; z: tongue flat behind the teeth' },
  { kind: 'initial', a: 'ch', b: 'c', tip: 'ch: tongue curled back, puff of air; c: tongue flat behind the teeth, puff of air' },
  { kind: 'initial', a: 'sh', b: 's', tip: 'sh: tongue curled back; s: tongue flat behind the teeth' },
  { kind: 'initial', a: 'j', b: 'zh', tip: 'j: tongue flat, no air; zh: tongue curled back' },
  { kind: 'initial', a: 'q', b: 'ch', tip: 'q: tongue flat, puff of air; ch: tongue curled back' },
  { kind: 'initial', a: 'x', b: 'sh', tip: 'x: smile, tongue behind the lower teeth; sh: tongue curled back' },
  { kind: 'initial', a: 'b', b: 'p', tip: 'b is unaspirated (no puff); p is aspirated (a puff of air)' },
  { kind: 'initial', a: 'd', b: 't', tip: 'd is unaspirated (no puff); t is aspirated (a puff of air)' },
  { kind: 'initial', a: 'g', b: 'k', tip: 'g is unaspirated (no puff); k is aspirated (a puff of air)' },
  { kind: 'initial', a: 'n', b: 'l', tip: 'n: tongue tip on the ridge behind the teeth, nasal; l: same spot, air flows around the sides' },
  { kind: 'initial', a: 'r', b: 'l', tip: 'r: tongue curled back, buzzing; l: tongue tip touches the ridge' },
  { kind: 'initial', a: 'h', b: 'f', tip: 'h: back of the tongue near the soft palate; f: lower lip touches the upper teeth' },
  { kind: 'final', a: 'an', b: 'ang', tip: 'an ends with the tongue tip on the ridge; ang ends with the back of the tongue raised' },
  { kind: 'final', a: 'en', b: 'eng', tip: 'en ends with -n; eng ends with -ng' },
  { kind: 'final', a: 'in', b: 'ing', tip: 'in ends with -n; ing ends with -ng' },
  { kind: 'final', a: 'u', b: 'v', tip: 'ü: say “ee” with rounded lips' },
  { kind: 'final', a: 'ie', b: 'ue', tip: 'ie: “yeh”; üe: start with rounded “ü” and glide into “e”' },
  { kind: 'final', a: 'ou', b: 'uo', tip: 'ou: “oh”; uo: glide through “u” into “o”' },
]

const FINALS = [...new Set(SYLLABLES.map((s) => splitInitial(s).final))]

/** Audio-backed syllable pairs (same tone) that differ only in the contrasted sound. */
function pairsFor(c: Contrast, avail: Set<string>): [string, string][] {
  const out: [string, string][] = []
  const others = c.kind === 'initial' ? FINALS : ['', ...INITIALS]
  for (const x of others) {
    const a0 = c.kind === 'initial' ? c.a + x : x + c.a
    const b0 = c.kind === 'initial' ? c.b + x : x + c.b
    if (!isValidSyllable(a0) || !isValidSyllable(b0)) continue
    for (const t of [1, 2, 3, 4]) {
      const A = a0 + t
      const B = b0 + t
      if (avail.has(A) && avail.has(B) && canonical(A) !== canonical(B)) out.push([A, B])
    }
  }
  return out
}

interface Q {
  c: Contrast
  target: string
  opts: [string, string]
}

export default function InitialsFinals() {
  const avail = useAvailable()
  const usable = useMemo(
    () => (avail ? CONTRASTS.map((c) => ({ c, pairs: pairsFor(c, avail) })).filter((e) => e.pairs.length > 0) : []),
    [avail],
  )

  const [q, setQ] = useState<Q | null>(null)
  const [guess, setGuess] = useState<string | null>(null)
  const [score, setScore] = useState({ ok: 0, n: 0 })
  const t0 = useRef(0)
  const replay = useAutoplay(q, (x) => playSyllable(x.target))

  const next = () => {
    if (!usable.length) return
    const entry = pick(usable)
    const [A, B] = pick(entry.pairs)
    t0.current = Date.now()
    setGuess(null)
    setQ({ c: entry.c, target: Math.random() < 0.5 ? A : B, opts: Math.random() < 0.5 ? [A, B] : [B, A] })
  }
  const choose = (s: string) => {
    if (!q || guess !== null) return
    setGuess(s)
    setScore((x) => ({ ok: x.ok + (s === q.target ? 1 : 0), n: x.n + 1 }))
    creditSince(t0.current)
  }

  if (!usable.length) {
    return (
      <section className="card">
        <p className="muted">{avail ? 'No audio for these contrasts yet.' : 'Loading audio…'}</p>
      </section>
    )
  }

  if (!q) {
    return (
      <section className="card stack center">
        <h2>Initials &amp; finals</h2>
        <p>Each round plays one syllable from a minimal pair. Pick the one you heard. Sounds that are easy to mix up are the most important to train.</p>
        <button type="button" className="btn btn-primary btn-block" onClick={next}>
          Start
        </button>
      </section>
    )
  }

  return (
    <section className="card stack">
      <p className="small muted">
        Score {score.ok}/{score.n} · contrast: <strong>{q.c.a} vs {q.c.b}</strong> ({q.c.kind})
      </p>
      <div className="center">
        <PlayButton size="lg" label="Replay" onPlay={replay} />
      </div>
      <div className="grid-2">
        {q.opts.map((s) => {
          const state = guess === null ? '' : s === q.target ? 'correct' : s === guess ? 'wrong' : ''
          return (
            <button key={s} type="button" className={`choice bc-choice ${state}`.trim()} onClick={() => choose(s)}>
              <span className="pinyin-lg">{numToMark(s)}</span>
            </button>
          )
        })}
      </div>
      {guess !== null && (
        <>
          <p className={`feedback ${guess === q.target ? 'ok' : 'bad'}`}>{guess === q.target ? 'Correct!' : 'Not quite.'}</p>
          <p className="small">
            <strong>{q.c.a} vs {q.c.b}:</strong> {q.c.tip}
          </p>
          <button type="button" className="btn btn-primary btn-block" autoFocus onClick={next}>
            Next
          </button>
        </>
      )}
    </section>
  )
}
