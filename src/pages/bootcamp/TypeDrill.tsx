import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { PinyinText } from '../../components/PinyinText'
import { PlayButton } from '../../components/PlayButton'
import { playSyllable } from '../../lib/audio'
import { compareSyllables, isCorrect, parseInput } from '../../lib/pinyin'
import type { SylResult } from '../../lib/pinyin'
import { creditSince, pick, useAutoplay, useAvailable, withTones } from './shared'

export default function TypeDrill() {
  const avail = useAvailable()
  const pool = useMemo(() => (avail ? withTones(avail, [1, 2, 3, 4]) : []), [avail])

  const [q, setQ] = useState<{ syl: string } | null>(null)
  const [text, setText] = useState('')
  const [res, setRes] = useState<{ ok: boolean; r: SylResult } | null>(null)
  const [score, setScore] = useState({ ok: 0, n: 0 })
  const t0 = useRef(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const replay = useAutoplay(q, (x) => playSyllable(x.syl))

  useEffect(() => {
    inputRef.current?.focus()
  }, [q])

  const ask = () => {
    if (!pool.length) return
    t0.current = Date.now()
    setText('')
    setRes(null)
    setQ({ syl: pick(pool) })
  }

  const check = () => {
    if (!q || res || !text.trim()) return
    const given = parseInput(text)
    const [r] = compareSyllables([q.syl], given)
    const ok = isCorrect([r], given)
    setRes({ ok, r })
    setScore((s) => ({ ok: s.ok + (ok ? 1 : 0), n: s.n + 1 }))
    creditSince(t0.current)
  }

  const onKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    if (res) ask()
    else check()
  }

  if (!q) {
    return (
      <section className="card stack center">
        <h2>Type what you hear</h2>
        <p>You will hear one syllable. Type it with tone numbers (ma3) or tone marks (mǎ), then press Enter.</p>
        <button type="button" className="btn btn-primary btn-block" onClick={ask} disabled={!pool.length}>
          {avail ? 'Start' : 'Loading audio…'}
        </button>
      </section>
    )
  }

  const parts = res
    ? [
        { label: 'Initial', ok: res.r.initialOk },
        { label: 'Final', ok: res.r.finalOk },
        { label: 'Tone', ok: res.r.toneOk },
      ]
    : []

  return (
    <section className="card stack">
      <p className="small muted">Score {score.ok}/{score.n}</p>
      <div className="center">
        <PlayButton size="lg" label="Replay" onPlay={replay} />
      </div>
      <label className="stack">
        <span className="small muted">Your answer (e.g. ma3 or mǎ)</span>
        <input
          ref={inputRef}
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          style={{ fontSize: '1.5rem', padding: '0.6rem', borderRadius: 10 }}
        />
      </label>
      {res && (
        <>
          <div className="row">
            {parts.map((p) => (
              <span key={p.label} className={p.ok ? 'ok' : 'bad'}>
                {p.label} {p.ok ? '✓' : '✗'}
              </span>
            ))}
          </div>
          <p className={`feedback ${res.ok ? 'ok' : 'bad'}`}>
            {res.ok ? 'Correct!' : 'Not quite.'} Answer: <PinyinText pinyin={q.syl} size="lg" />
          </p>
          {res.r.given && (
            <p className="small muted">
              You typed: <PinyinText pinyin={res.r.given} size="sm" />
            </p>
          )}
          <button type="button" className="btn btn-primary btn-block" onClick={ask}>
            Next <span className="small">(Enter)</span>
          </button>
        </>
      )}
    </section>
  )
}
