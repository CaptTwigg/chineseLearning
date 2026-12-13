import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card, type Grade } from 'ts-fsrs'
import { ITEM_BY_ID } from '../data/topics'
import type { Item, ReviewLogEntry, Skill, TopicId } from '../types'
import { load, save, today, update } from './db'

const scheduler = fsrs(generatorParameters({ enable_fuzz: true, enable_short_term: true }))

export { Rating }
export const cardKey = (itemId: string, skill: Skill) => `${itemId}|${skill}`

export interface QueueEntry {
  item: Item
  skill: Skill
  isNew: boolean
}

async function allItems(): Promise<Map<string, Item>> {
  const mine = await load('myPhrases')
  const m = new Map(ITEM_BY_ID)
  for (const p of mine) m.set(p.id, p)
  return m
}

/** Number of cards introduced today (for the new-per-day limit). */
export async function newIntroducedToday(): Promise<number> {
  const log = await load('log')
  const d = today()
  const firstSeen = new Map<string, string>()
  for (const e of log) {
    const k = cardKey(e.itemId, e.skill)
    if (!firstSeen.has(k)) firstSeen.set(k, e.t)
  }
  let n = 0
  for (const t of firstSeen.values()) if (today(new Date(t)) === d) n++
  return n
}

/**
 * Build a practice queue for one skill: due reviews first (oldest due first), then new items
 * from the selected topics up to the daily new-item limit.
 */
export async function buildQueue(skill: Skill, topics: TopicId[], max = 20): Promise<QueueEntry[]> {
  const [cards, settings, items] = await Promise.all([load('cards'), load('settings'), allItems()])
  const now = Date.now()
  const topicSet = new Set(topics)
  const due: QueueEntry[] = []
  for (const [k, c] of Object.entries(cards)) {
    const [id, s] = k.split('|')
    const item = items.get(id)
    if (s !== skill || !item || !topicSet.has(item.topic)) continue
    if (new Date(c.due).getTime() <= now) due.push({ item, skill, isNew: false })
  }
  due.sort((a, b) => new Date(cards[cardKey(a.item.id, skill)].due).getTime() - new Date(cards[cardKey(b.item.id, skill)].due).getTime())
  const queue = due.slice(0, max)
  const newLeft = Math.max(0, settings.newPerDay - (await newIntroducedToday()))
  if (queue.length < max && newLeft > 0) {
    const fresh = [...items.values()].filter((i) => topicSet.has(i.topic) && !cards[cardKey(i.id, skill)])
    // words before phrases so phrases build on known words
    fresh.sort((a, b) => (a.kind === b.kind ? a.id.localeCompare(b.id) : a.kind === 'word' ? -1 : 1))
    for (const item of fresh.slice(0, Math.min(newLeft, max - queue.length))) queue.push({ item, skill, isNew: true })
  }
  return queue
}

/** Count due cards per skill (for the home screen). */
export async function dueCounts(): Promise<Record<Skill, number>> {
  const cards = await load('cards')
  const out: Record<Skill, number> = { listen: 0, pinyin: 0, speak: 0 }
  const now = Date.now()
  for (const [k, c] of Object.entries(cards)) {
    const s = k.split('|')[1] as Skill
    if (new Date(c.due).getTime() <= now) out[s]++
  }
  return out
}

/** Record an answer: updates the FSRS card and appends to the review log. */
export async function review(itemId: string, skill: Skill, grade: Grade, extra?: Pick<ReviewLogEntry, 'tones'>): Promise<Card> {
  const cards = await load('cards')
  const key = cardKey(itemId, skill)
  const now = new Date()
  const prev = cards[key] ?? createEmptyCard(now)
  const { card } = scheduler.next(prev, now, grade)
  await save('cards', { ...cards, [key]: card })
  await update('log', (log) => [...log, { t: now.toISOString(), itemId, skill, correct: grade !== Rating.Again, ...extra }])
  return card
}

/** Map a correct/incorrect answer (+ optional hesitation) to an FSRS grade. */
export function gradeFrom(correct: boolean, attempts = 1, slow = false): Grade {
  if (!correct) return Rating.Again
  if (attempts > 1 || slow) return Rating.Hard
  return Rating.Good
}

export function isLearned(c: Card | undefined): boolean {
  return !!c && c.state === State.Review
}
