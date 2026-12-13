import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { PinyinText } from '../components/PinyinText'
import { ITEMS, TOPICS, topicHasContent } from '../data/topics'
import type { Topic } from '../data/topics'
import { playItem } from '../lib/audio'
import { useDb } from '../lib/db'
import { cardKey, isLearned } from '../lib/srs'
import type { Item, Skill, TopicId } from '../types'

const MODES: { id: Skill; label: string; hint: string }[] = [
  { id: 'listen', label: 'Listen → meaning', hint: 'Hear the Mandarin and pick what it means.' },
  { id: 'pinyin', label: 'Type pinyin', hint: 'Hear it, then type the pinyin with tone numbers.' },
  { id: 'speak', label: 'Speak', hint: 'Read the pinyin and English, then say it aloud.' },
]

const MINE_TOPIC: Topic = { id: 'mine', name: 'My phrases', emoji: '⭐', blurb: 'Phrases you added yourself' }
const SELECTED_KEY = 'selectedTopics'

function readStoredSelection(): TopicId[] | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SELECTED_KEY) ?? 'null')
    return Array.isArray(v) ? (v as TopicId[]) : null
  } catch {
    return null
  }
}

const isSkill = (v: string | null): v is Skill => MODES.some((m) => m.id === v)

export default function Topics() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const modeParam = params.get('mode')
  const mode: Skill = isSkill(modeParam) ? modeParam : 'listen'
  const modeInfo = MODES.find((m) => m.id === mode) ?? MODES[0]

  const [cards] = useDb('cards')
  const [myPhrases] = useDb('myPhrases')
  const [stored, setStored] = useState<TopicId[] | null>(readStoredSelection)

  const mine = myPhrases ?? []
  const allItems: Item[] = [...ITEMS, ...mine]
  const topics: Topic[] = [...TOPICS.filter((t) => topicHasContent(t.id)), ...(mine.length ? [MINE_TOPIC] : [])]
  // No stored choice yet means every visible topic is selected.
  const selectedIds = topics.map((t) => t.id).filter((id) => !stored || stored.includes(id))

  function choose(next: TopicId[]) {
    setStored(next)
    localStorage.setItem(SELECTED_KEY, JSON.stringify(next))
  }

  function toggle(id: TopicId) {
    choose(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id])
  }

  function setMode(m: Skill) {
    setParams({ mode: m }, { replace: true })
  }

  return (
    <div>
      <div className="topbar">
        <h1>Topics</h1>
      </div>

      <div className="tabs" role="group" aria-label="Practice type">
        {MODES.map((m) => (
          <button key={m.id} type="button" className={m.id === mode ? 'active' : ''} aria-pressed={m.id === mode} onClick={() => setMode(m.id)}>
            {m.label}
          </button>
        ))}
      </div>
      <p className="small muted">{modeInfo.hint}</p>

      <div className="row" style={{ marginBottom: '0.8rem' }}>
        <strong>
          {selectedIds.length} of {topics.length} selected
        </strong>
        <span className="spacer" />
        <button type="button" onClick={() => choose(topics.map((t) => t.id))}>
          Select all
        </button>
        <button type="button" onClick={() => choose([])}>
          Clear
        </button>
      </div>

      {topics.map((t) => {
        const items = allItems.filter((i) => i.topic === t.id)
        const learned = items.filter((i) => isLearned(cards?.[cardKey(i.id, mode)])).length
        const on = selectedIds.includes(t.id)
        return (
          <div key={t.id} className="card">
            <button type="button" className="topic-card" aria-pressed={on} onClick={() => toggle(t.id)}>
              <span className="topic-emoji" aria-hidden>
                {t.emoji}
              </span>
              <span className="topic-text">
                <strong>{t.name}</strong>
                <span className="small muted">{t.blurb}</span>
                <span className="small">
                  {learned} learned / {items.length}
                </span>
              </span>
              <span aria-hidden>{on ? '✓' : ''}</span>
            </button>

            <details className="browse">
              <summary>Browse items ({items.length})</summary>
              <div className="stack" style={{ marginTop: '0.4rem' }}>
                {items.map((it) => (
                  <div key={it.id} className="row browse-item">
                    <PinyinText pinyin={it.pinyin} size="sm" />
                    <span className="small muted spacer">{it.en}</span>
                    <button type="button" className="play-btn play-md" aria-label={`Play: ${it.en}`} onClick={() => void playItem(it)}>
                      ▶
                    </button>
                  </div>
                ))}
              </div>
            </details>
          </div>
        )
      })}

      <button type="button" className="btn-primary btn-block" disabled={selectedIds.length === 0} onClick={() => navigate(`/practice?mode=${mode}&topics=${selectedIds.join(',')}`)}>
        Start practice
      </button>
    </div>
  )
}

