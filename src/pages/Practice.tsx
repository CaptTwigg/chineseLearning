import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { PinyinText } from '../components/PinyinText'
import { PlayButton } from '../components/PlayButton'
import { ProgressBar } from '../components/ProgressBar'
import { ITEMS, TOPICS, topicHasContent } from '../data/topics'
import { playItem, stop } from '../lib/audio'
import { load } from '../lib/db'
import { compareSyllables, parseInput, parseSyl, type SylResult } from '../lib/pinyin'
import { buildQueue, gradeFrom, review, type QueueEntry } from '../lib/srs'
import type { Item, Skill, TopicId } from '../types'
import SpeakExercise from './practice/SpeakExercise'
import { gradePinyin, Players, SandhiHint, SyllableFeedback, useTimer } from './practice/shared'

const MODES: { id: Skill; label: string }[] = [
  { id: 'listen', label: '🎧 Meaning' },
  { id: 'pinyin', label: '⌨️ Type pinyin' },
  { id: 'speak', label: '🎙️ Speak' },
]

function defaultTopics(): TopicId[] {
  try {
    const saved = JSON.parse(localStorage.getItem('selectedTopics') ?? 'null') as TopicId[] | null
    if (saved?.length) return saved
  } catch { /* ignore */ }
  return TOPICS.map((t) => t.id).filter((t) => t !== 'mine' && topicHasContent(t))
}

function shuffle<T>(a: T[]): T[] {
  const b = [...a]
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[b[i], b[j]] = [b[j], b[i]]
  }
  return b
}

export default function Practice() {
  const [params, setParams] = useSearchParams()
  const mode = (MODES.some((m) => m.id === params.get('mode')) ? params.get('mode') : 'listen') as Skill
  const topicsParam = params.get('topics')
  const topics = useMemo(() => (topicsParam ? (topicsParam.split(',') as TopicId[]) : defaultTopics()), [topicsParam])

  const [queue, setQueue] = useState<QueueEntry[] | null>(null)
  const [idx, setIdx] = useState(0)
  const [stats, setStats] = useState({ right: 0, total: 0 })
  const [round, setRound] = useState(0)

  useEffect(() => {
    let alive = true
    setQueue(null)
    setIdx(0)
    setStats({ right: 0, total: 0 })
    buildQueue(mode, topics, 20).then((q) => alive && setQueue(q))
    return () => {
      alive = false
      stop()
    }
  }, [mode, topics, round])

  const setMode = (m: Skill) => {
    const p = new URLSearchParams(params)
    p.set('mode', m)
    setParams(p, { replace: true })
  }

  const done = (correct: boolean) => {
    setStats((s) => ({ right: s.right + (correct ? 1 : 0), total: s.total + 1 }))
    setIdx((i) => i + 1)
  }

  const entry = queue?.[idx]
  return (
    <div>
      <div className="topbar">
        <h1>Practice</h1>
        <Link to={`/topics?mode=${mode}`} className="btn small">Topics</Link>
      </div>
      <div className="tabs" role="tablist">
        {MODES.map((m) => (
          <button key={m.id} role="tab" aria-selected={m.id === mode} className={m.id === mode ? 'active' : ''} onClick={() => setMode(m.id)}>
            {m.label}
          </button>
        ))}
      </div>

      {!queue ? (
        <p className="muted">Loading…</p>
      ) : queue.length === 0 ? (
        <section className="card center">
          <h2>All caught up 🎉</h2>
          <p className="muted">Nothing due and today's new items are done for these topics. Try other topics, the pinyin bootcamp, or come back tomorrow.</p>
          <div className="stack">
            <Link to="/topics" className="btn btn-block">Choose topics</Link>
            <Link to="/bootcamp" className="btn btn-block">Pinyin bootcamp</Link>
          </div>
        </section>
      ) : !entry ? (
        <section className="card center">
          <h2>Round done</h2>
          <p className="pinyin-lg">{stats.right} / {stats.total}</p>
          <button className="btn-primary btn-block" onClick={() => setRound((r) => r + 1)}>Keep going</button>
          <Link to="/" className="btn btn-block" style={{ marginTop: '0.5rem' }}>Home</Link>
        </section>
      ) : (
        <>
          <div className="row small muted" style={{ margin: '0.5rem 0' }}>
            <span>{idx + 1} / {queue.length}</span>
            <span className="spacer" />
            {entry.isNew ? <span className="badge">new</span> : null}
          </div>
          <ProgressBar value={idx / queue.length} label="Round progress" />
          <Exercise key={`${round}-${idx}`} entry={entry} onDone={done} />
        </>
      )}
    </div>
  )
}

function Exercise({ entry, onDone }: { entry: QueueEntry; onDone: (correct: boolean) => void }) {
  const [introDone, setIntroDone] = useState(!entry.isNew)
  if (!introDone) return <Intro item={entry.item} onNext={() => setIntroDone(true)} />
  if (entry.skill === 'listen') return <ListenExercise item={entry.item} onDone={onDone} />
  if (entry.skill === 'pinyin') return <PinyinExercise item={entry.item} onDone={onDone} />
  return <SpeakExercise item={entry.item} onDone={onDone} />
}

function Intro({ item, onNext }: { item: Item; onNext: () => void }) {
  useEffect(() => {
    playItem(item).catch(() => {})
  }, [item])
  return (
    <section className="card center">
      <p className="muted small">New {item.kind}</p>
      <PinyinText pinyin={item.pinyin} hanzi={item.hanzi} size="xl" />
      <p style={{ fontSize: '1.15rem' }}>{item.en}</p>
      <SandhiHint item={item} />
      {item.note ? <p className="muted small">{item.note}</p> : null}
      <div className="row" style={{ justifyContent: 'center' }}>
        <PlayButton onPlay={() => playItem(item)} label="Play" size="lg" />
        <PlayButton onPlay={() => playItem(item, { slow: true })} label="Slow" />
      </div>
      <button className="btn-primary btn-block" style={{ marginTop: '1rem' }} onClick={onNext} autoFocus>Got it →</button>
    </section>
  )
}

function useAutoplay(item: Item) {
  useEffect(() => {
    playItem(item).catch(() => {})
    return () => stop()
  }, [item])
}

function ListenExercise({ item, onDone }: { item: Item; onDone: (correct: boolean) => void }) {
  useAutoplay(item)
  const tick = useTimer()
  const start = useRef(Date.now())
  const options = useMemo(() => {
    const pool = ITEMS.filter((i) => i.id !== item.id && i.kind === item.kind && i.en !== item.en)
    const sameTopic = shuffle(pool.filter((i) => i.topic === item.topic)).slice(0, 2)
    const rest = shuffle(pool.filter((i) => !sameTopic.includes(i))).slice(0, 3 - sameTopic.length)
    return shuffle([item, ...sameTopic, ...rest])
  }, [item])
  const [picked, setPicked] = useState<Item | null>(null)

  const pick = (o: Item) => {
    if (picked) return
    setPicked(o)
    tick()
    const correct = o.id === item.id
    review(item.id, 'listen', gradeFrom(correct, 1, Date.now() - start.current > 15000))
    if (!correct) playItem(item).catch(() => {})
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement) return
      const n = Number(e.key)
      if (!picked && n >= 1 && n <= options.length) pick(options[n - 1])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <section className="card">
      <p className="center muted small">What does this mean?</p>
      <Players item={item} />
      <div className="stack" style={{ marginTop: '1rem' }}>
        {options.map((o, i) => (
          <button
            key={o.id}
            className={`choice btn-block${picked ? (o.id === item.id ? ' correct' : o.id === picked.id ? ' wrong' : '') : ''}`}
            onClick={() => pick(o)}
            disabled={!!picked && o.id !== item.id && o.id !== picked.id}
          >
            <span className="muted small">{i + 1}</span> {o.en}
          </button>
        ))}
      </div>
      {picked ? (
        <div className={`feedback ${picked.id === item.id ? 'ok' : 'bad'}`}>
          <div>{picked.id === item.id ? 'Correct!' : 'Not quite.'}</div>
          <PinyinText pinyin={item.pinyin} hanzi={item.hanzi} size="lg" /> <span>— {item.en}</span>
          <SandhiHint item={item} />
          {item.note ? <p className="small muted">{item.note}</p> : null}
          <button className="btn-primary btn-block" style={{ marginTop: '0.75rem' }} onClick={() => onDone(picked.id === item.id)} autoFocus>Next →</button>
        </div>
      ) : null}
    </section>
  )
}

function PinyinExercise({ item, onDone }: { item: Item; onDone: (correct: boolean) => void }) {
  useAutoplay(item)
  const tick = useTimer()
  const [text, setText] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<SylResult[] | null>(null)
  const [finished, setFinished] = useState<boolean | null>(null)
  const target = item.pinyin.split(' ')

  const finish = (correct: boolean, attempts: number, res: SylResult[]) => {
    tick()
    setFinished(correct)
    review(item.id, 'pinyin', gradeFrom(correct, attempts), { tones: res.map((r) => ({ tone: parseSyl(r.target).tone, ok: r.toneOk })) })
    if (!correct) playItem(item, { slow: true }).catch(() => {})
  }

  const check = () => {
    const given = parseInput(text)
    if (!given.length) return
    const res = gradePinyin(item, given)
    const correct = given.length === target.length && res.every((r) => r.initialOk && r.finalOk && r.toneOk)
    const n = attempt + 1
    setAttempt(n)
    setResult(res)
    if (correct || n >= 2) finish(correct, n, res)
  }

  const giveUp = () => finish(false, attempt || 1, result ?? compareSyllables(target, []))

  return (
    <section className="card">
      <p className="center muted small">Type what you hear (e.g. <code>ni3 hao3</code> or <code>nǐ hǎo</code>)</p>
      <Players item={item} />
      {finished === null ? <p className="center muted small">{target.length} syllable{target.length > 1 ? 's' : ''}</p> : null}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (finished !== null) onDone(finished)
          else check()
        }}
        style={{ marginTop: '1rem' }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="pinyin with tone numbers"
          autoFocus
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          readOnly={finished !== null}
          aria-label="Your pinyin"
          style={{ width: '100%', fontSize: '1.3rem' }}
        />
        {text && finished === null ? <p className="small muted">→ <PinyinText pinyin={parseInput(text).join(' ')} size="sm" /></p> : null}

        {result ? <SyllableFeedback res={result} /> : null}

        {finished === null ? (
          <div className="row" style={{ marginTop: '0.75rem' }}>
            <button type="button" onClick={giveUp}>Show answer</button>
            <span className="spacer" />
            <button type="submit" className="btn-primary">{attempt ? 'Try again' : 'Check'}</button>
          </div>
        ) : (
          <div className={`feedback ${finished ? 'ok' : 'bad'}`}>
            <div>{finished ? (attempt > 1 ? 'Got it on the second try.' : 'Perfect!') : 'The answer:'}</div>
            <PinyinText pinyin={item.pinyin} hanzi={item.hanzi} size="lg" />
            <span> — {item.en}</span>
            <SandhiHint item={item} />
            <button type="submit" className="btn-primary btn-block" style={{ marginTop: '0.75rem' }} autoFocus>Next →</button>
          </div>
        )}
      </form>
    </section>
  )
}

// Preload settings so the first autoplay uses the chosen voice without delay.
load('settings')
