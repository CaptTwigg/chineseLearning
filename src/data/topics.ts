import type { Item, TopicId } from '../types'

export interface Topic {
  id: TopicId
  name: string
  emoji: string
  blurb: string
}

export const TOPICS: Topic[] = [
  { id: 'greetings', name: 'Greetings & politeness', emoji: '👋', blurb: 'Hello, thanks, sorry, goodbye' },
  { id: 'family', name: 'Family & address terms', emoji: '👨‍👩‍👧', blurb: 'Who is who, and what to call them' },
  { id: 'food', name: 'Food & meals', emoji: '🥟', blurb: 'At the dinner table' },
  { id: 'feelings', name: 'Feelings & affection', emoji: '❤️', blurb: 'Love, worry, joy, encouragement' },
  { id: 'routine', name: 'Daily routine & home', emoji: '🏠', blurb: 'Waking up, cooking, sleeping' },
  { id: 'numbers', name: 'Numbers, time & dates', emoji: '🔢', blurb: 'Counting, days, clock, money' },
  { id: 'intro', name: 'About yourself', emoji: '🙋', blurb: 'Name, country, job, hobbies' },
  { id: 'health', name: 'Health & wellbeing', emoji: '🩺', blurb: 'Feeling ill, rest, take care' },
  { id: 'holidays', name: 'Holidays & traditions', emoji: '🧧', blurb: 'Spring Festival, birthdays, wishes' },
]

const modules = import.meta.glob<{ topic: TopicId; items: Omit<Item, 'topic'>[] }>('./content/*.json', { eager: true, import: 'default' })

export const ITEMS: Item[] = Object.values(modules).flatMap((m) => m.items.map((it) => ({ ...it, topic: m.topic })))

export const ITEM_BY_ID = new Map(ITEMS.map((i) => [i.id, i]))

export const itemsForTopic = (t: TopicId) => ITEMS.filter((i) => i.topic === t)

export const topicHasContent = (t: TopicId) => ITEMS.some((i) => i.topic === t)
