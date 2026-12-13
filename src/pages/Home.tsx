import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ProgressBar } from '../components/ProgressBar'
import { load, today, useDb } from '../lib/db'
import { dueCounts } from '../lib/srs'
import type { Skill } from '../types'

function streak(practice: Record<string, number>): number {
  let n = 0
  const d = new Date()
  if (!practice[today(d)]) d.setDate(d.getDate() - 1) // today not done yet doesn't break the streak
  while (practice[today(d)] && practice[today(d)] >= 60) {
    n++
    d.setDate(d.getDate() - 1)
  }
  return n
}

export default function Home() {
  const [practice] = useDb('practice')
  const [settings] = useDb('settings')
  const [due, setDue] = useState<Record<Skill, number> | null>(null)
  const [hasCards, setHasCards] = useState(true)

  useEffect(() => {
    dueCounts().then(setDue)
    load('cards').then((c) => setHasCards(Object.keys(c).length > 0))
  }, [])

  const secs = practice?.[today()] ?? 0
  const goal = (settings?.dailyMinutes ?? 10) * 60

  return (
    <div>
      <div className="topbar">
        <h1>Jīntiān <span className="muted small">today</span></h1>
        <Link to="/settings" className="btn" aria-label="Settings">⚙️</Link>
      </div>

      <section className="card">
        <div className="row">
          <strong>{Math.floor(secs / 60)} / {goal / 60} min</strong>
          <span className="spacer" />
          <span className="badge">🔥 {streak(practice ?? {})} day streak</span>
        </div>
        <div style={{ margin: '0.6rem 0' }}>
          <ProgressBar value={secs / goal} label="Daily goal" />
        </div>
        {secs >= goal ? <p className="ok small">Daily goal reached. Tài bàng le!</p> : null}
      </section>

      {!hasCards ? (
        <section className="card">
          <h2>New here? Start with the sounds</h2>
          <p className="muted">Mandarin has 4 tones plus a neutral tone. A few minutes in the pinyin bootcamp makes everything else easier.</p>
          <Link to="/bootcamp" className="btn btn-primary btn-block">Start pinyin bootcamp</Link>
        </section>
      ) : null}

      <section className="card">
        <h2>Practice</h2>
        <div className="stack">
          <Link to="/practice?mode=listen" className="btn btn-block choice">🎧 Listen → meaning {due ? <span className="badge">{due.listen} due</span> : null}</Link>
          <Link to="/practice?mode=pinyin" className="btn btn-block choice">⌨️ Listen → type pinyin {due ? <span className="badge">{due.pinyin} due</span> : null}</Link>
          <Link to="/practice?mode=speak" className="btn btn-block choice">🎙️ Speak & shadow {due ? <span className="badge">{due.speak} due</span> : null}</Link>
          <Link to="/topics" className="btn btn-block">Choose topics</Link>
        </div>
      </section>

      <section className="card">
        <h2>More</h2>
        <div className="grid-2">
          <Link to="/bootcamp" className="btn">🔤 Pinyin bootcamp</Link>
          <Link to="/pitch" className="btn">📈 Tone mirror</Link>
          <Link to="/chat" className="btn">💬 Family role-play</Link>
          <Link to="/phrases" className="btn">⭐ My phrases</Link>
        </div>
      </section>
    </div>
  )
}
