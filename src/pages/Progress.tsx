import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ProgressBar } from '../components/ProgressBar'
import { ITEMS, TOPICS, topicHasContent } from '../data/topics'
import type { Topic } from '../data/topics'
import { today, useDb } from '../lib/db'
import { cardKey, isLearned } from '../lib/srs'
import type { Skill } from '../types'

const DAY_MS = 86_400_000
const STATS_WINDOW_DAYS = 30
const MIN_TONE_SAMPLES = 5
const STREAK_MIN_SECONDS = 60
const SKILLS: { id: Skill; label: string }[] = [
  { id: 'listen', label: 'Listen → meaning' },
  { id: 'pinyin', label: 'Type pinyin' },
  { id: 'speak', label: 'Speak' },
]
const TONES = [
  { tone: 1, label: 'Tone 1 high flat' },
  { tone: 2, label: 'Tone 2 rising' },
  { tone: 3, label: 'Tone 3 dip' },
  { tone: 4, label: 'Tone 4 falling' },
  { tone: 5, label: 'Neutral' },
]
const MINE_TOPIC: Topic = { id: 'mine', name: 'My phrases', emoji: '⭐', blurb: 'Phrases you added yourself' }

/** Day string N days before today (local time). */
function dayOffset(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return today(d)
}

/** Consecutive days with enough practice; today only counts once it's done. */
function streak(practice: Record<string, number>): number {
  const d = new Date()
  if (!((practice[today(d)] ?? 0) >= STREAK_MIN_SECONDS)) d.setDate(d.getDate() - 1)
  let n = 0
  while ((practice[today(d)] ?? 0) >= STREAK_MIN_SECONDS) {
    n++
    d.setDate(d.getDate() - 1)
  }
  return n
}

const pct = (ok: number, total: number) => (total ? Math.round((ok / total) * 100) : 0)

export default function Progress() {
  const [cards] = useDb('cards')
  const [log] = useDb('log')
  const [practice] = useDb('practice')
  const [settings] = useDb('settings')
  const [myPhrases] = useDb('myPhrases')

  const loaded = !!(cards && log && practice && settings && myPhrases)
  const c = cards ?? {}
  const entries = log ?? []
  const p = practice ?? {}
  const goalMinutes = settings?.dailyMinutes ?? 10
  const mine = myPhrases ?? []

  const allItems = [...ITEMS, ...mine]
  const topics: Topic[] = [...TOPICS.filter((t) => topicHasContent(t.id)), ...(mine.length ? [MINE_TOPIC] : [])]

  const learnedIds = new Set<string>()
  for (const [k, card] of Object.entries(c)) if (isLearned(card)) learnedIds.add(k.split('|')[0])
  const reviewsToday = entries.filter((e) => today(new Date(e.t)) === today()).length
  const totalMinutes = Math.floor(Object.values(p).reduce((a, b) => a + b, 0) / 60)

  const days = Array.from({ length: 14 }, (_, i) => {
    const day = dayOffset(13 - i)
    return {
      day,
      minutes: Math.round((p[day] ?? 0) / 60),
      label: new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'narrow' }),
    }
  })
  const chartScale = Math.max(goalMinutes, 1, ...days.map((d) => d.minutes))

  const [since] = useState(() => Date.now() - STATS_WINDOW_DAYS * DAY_MS)
  const recent = entries.filter((e) => new Date(e.t).getTime() >= since)

  const skillStats = SKILLS.map((s) => {
    const es = recent.filter((e) => e.skill === s.id)
    return { ...s, total: es.length, ok: es.filter((e) => e.correct).length }
  })

  const toneStats = TONES.map((t) => {
    let total = 0
    let ok = 0
    for (const e of recent) {
      for (const x of e.tones ?? []) {
        if (x.tone !== t.tone) continue
        total++
        if (x.ok) ok++
      }
    }
    return { ...t, total, ok }
  })
  const weakest = toneStats
    .filter((t) => t.total >= MIN_TONE_SAMPLES)
    .sort((a, b) => a.ok / a.total - b.ok / b.total)[0]

  const topicRows = topics.map((t) => {
    const items = allItems.filter((i) => i.topic === t.id)
    const done = items.filter((i) => SKILLS.some((s) => isLearned(c[cardKey(i.id, s.id)]))).length
    return { ...t, done, total: items.length }
  })

  return (
    <div>
      <div className="topbar">
        <h1>Progress</h1>
      </div>

      {!loaded ? (
        <p className="muted">Loading…</p>
      ) : entries.length === 0 ? (
        <section className="card center">
          <h2>No practice yet</h2>
          <p className="muted">Learn the sounds in the pinyin bootcamp, then practise some topics. Your streak, accuracy and tone stats will show up here.</p>
          <div className="grid-2">
            <Link to="/bootcamp" className="btn btn-primary">
              Pinyin bootcamp
            </Link>
            <Link to="/topics" className="btn">
              Choose topics
            </Link>
          </div>
        </section>
      ) : (
        <>
          <div className="grid-2">
            <div className="card">
              <div className="muted small">Streak</div>
              <div className="stat-value">🔥 {streak(p)} days</div>
            </div>
            <div className="card">
              <div className="muted small">Practised</div>
              <div className="stat-value">{totalMinutes} min</div>
            </div>
            <div className="card">
              <div className="muted small">Items learned</div>
              <div className="stat-value">{learnedIds.size}</div>
            </div>
            <div className="card">
              <div className="muted small">Reviews today</div>
              <div className="stat-value">{reviewsToday}</div>
            </div>
          </div>

          <section className="card">
            <h2>Last 14 days</h2>
            <p className="small muted">Minutes practised. Goal: {goalMinutes} min a day.</p>
            <div className="chart" role="group" aria-label="Minutes practised, last 14 days">
              {days.map((d) => (
                <div key={d.day} className="chart-col">
                  <div className="chart-bar" role="img" aria-label={`${d.day}: ${d.minutes} minutes`} title={`${d.day}: ${d.minutes} min`}>
                    <div style={{ transform: `scaleY(${d.minutes / chartScale})` }} />
                  </div>
                  <span className="chart-day" aria-hidden>
                    {d.label}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="card">
            <h2>Accuracy by skill</h2>
            <p className="small muted">Last {STATS_WINDOW_DAYS} days.</p>
            <div className="stack">
              {skillStats.map((s) => (
                <div key={s.id}>
                  <div className="row small">
                    <span>{s.label}</span>
                    <span className="spacer" />
                    <span className="muted">{s.total ? `${pct(s.ok, s.total)}% (${s.ok}/${s.total})` : 'no answers yet'}</span>
                  </div>
                  <ProgressBar value={s.total ? s.ok / s.total : 0} label={`${s.label} accuracy`} />
                </div>
              ))}
            </div>
          </section>

          <section className="card">
            <h2>Accuracy by tone</h2>
            <p className="small muted">Last {STATS_WINDOW_DAYS} days.</p>
            <div className="stack">
              {toneStats.map((t) => (
                <div key={t.tone}>
                  <div className="row small">
                    <span className={`tone-${t.tone}`}>{t.label}</span>
                    <span className="spacer" />
                    <span className="muted">{t.total ? `${pct(t.ok, t.total)}% (${t.ok}/${t.total})` : 'no samples yet'}</span>
                  </div>
                  <ProgressBar value={t.total ? t.ok / t.total : 0} label={`${t.label} accuracy`} />
                </div>
              ))}
            </div>
            {weakest ? (
              <p className="feedback" style={{ marginTop: '0.8rem' }}>
                Focus on{' '}
                <strong className={`tone-${weakest.tone}`}>{weakest.label}</strong> — {pct(weakest.ok, weakest.total)}% right over {weakest.total} tries.
              </p>
            ) : (
              <p className="small muted">Weakest tone appears after {MIN_TONE_SAMPLES} answers per tone.</p>
            )}
          </section>

          <section className="card">
            <h2>By topic</h2>
            <p className="small muted">Items learned in each topic.</p>
            <div className="stack">
              {topicRows.map((t) => (
                <div key={t.id}>
                  <div className="row small">
                    <span>
                      {t.emoji} {t.name}
                    </span>
                    <span className="spacer" />
                    <span className="muted">
                      {t.done} / {t.total}
                    </span>
                  </div>
                  <ProgressBar value={t.total ? t.done / t.total : 0} label={`${t.name} learned`} />
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  )
}

