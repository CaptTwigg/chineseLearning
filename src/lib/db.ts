import { get, set } from 'idb-keyval'
import { useEffect, useState } from 'react'
import type { Card } from 'ts-fsrs'
import type { Item, Profile, ReviewLogEntry, Settings } from '../types'

export const DEFAULT_SETTINGS: Settings = {
  voice: 'f',
  dailyMinutes: 10,
  newPerDay: 5,
  showEnglish: true,
  asrMode: 'local',
  ai: { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini', dailyTokenCap: 20000 },
  gist: { token: '', gistId: '' },
}

export const DEFAULT_PROFILE: Profile = { myName: '', partnerName: '', members: [] }

export interface AiUsage {
  day: string
  tokens: number
  totalTokens: number
}

/** All persisted state lives under these keys in IndexedDB. */
export interface DbShape {
  settings: Settings
  profile: Profile
  cards: Record<string, Card> // key: `${itemId}|${skill}`
  log: ReviewLogEntry[]
  myPhrases: Item[]
  aiUsage: AiUsage
  practice: Record<string, number> // day (YYYY-MM-DD) -> seconds practised
  updatedAt: string
}

const defaults: { [K in keyof DbShape]: () => DbShape[K] } = {
  settings: () => structuredClone(DEFAULT_SETTINGS),
  profile: () => structuredClone(DEFAULT_PROFILE),
  cards: () => ({}),
  log: () => [],
  myPhrases: () => [],
  aiUsage: () => ({ day: '', tokens: 0, totalTokens: 0 }),
  practice: () => ({}),
  updatedAt: () => new Date(0).toISOString(),
}

export const DB_KEYS = Object.keys(defaults) as (keyof DbShape)[]

const cache: Partial<DbShape> = {}
const listeners = new Set<(key: keyof DbShape) => void>()
const changeListeners = new Set<() => void>()

/** Subscribe to user-made changes (not sync imports). Returns an unsubscribe function. */
export function onLocalChange(fn: () => void): () => void {
  changeListeners.add(fn)
  return () => changeListeners.delete(fn)
}

export async function load<K extends keyof DbShape>(key: K): Promise<DbShape[K]> {
  if (cache[key] !== undefined) return cache[key] as DbShape[K]
  const v = (await get(key)) as DbShape[K] | undefined
  let value = v ?? defaults[key]()
  if (key === 'settings') value = { ...DEFAULT_SETTINGS, ...(value as Settings) } as DbShape[K]
  cache[key] = value
  return value
}

export async function save<K extends keyof DbShape>(key: K, value: DbShape[K], touch = true): Promise<void> {
  cache[key] = value
  await set(key, value)
  if (touch && key !== 'updatedAt') {
    const now = new Date().toISOString()
    cache.updatedAt = now
    await set('updatedAt', now)
  }
  listeners.forEach((l) => l(key))
  if (touch && key !== 'updatedAt') changeListeners.forEach((l) => l())
}

export async function update<K extends keyof DbShape>(key: K, fn: (v: DbShape[K]) => DbShape[K]): Promise<DbShape[K]> {
  const next = fn(await load(key))
  await save(key, next)
  return next
}

/** React hook: subscribe to one persisted key. Returns undefined until loaded. */
export function useDb<K extends keyof DbShape>(key: K): [DbShape[K] | undefined, (v: DbShape[K]) => Promise<void>] {
  const [value, setValue] = useState<DbShape[K] | undefined>(cache[key] as DbShape[K] | undefined)
  useEffect(() => {
    let alive = true
    load(key).then((v) => alive && setValue(v))
    const l = (k: keyof DbShape) => {
      if (k === key) setValue(cache[key] as DbShape[K])
    }
    listeners.add(l)
    return () => {
      alive = false
      listeners.delete(l)
    }
  }, [key])
  return [value, (v) => save(key, v)]
}

export const today = (d = new Date()) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
  return z.toISOString().slice(0, 10)
}

/** Add practice time (seconds) to today's total. */
export function addPracticeSeconds(sec: number) {
  return update('practice', (p) => ({ ...p, [today()]: (p[today()] ?? 0) + sec }))
}

export async function exportAll(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = { app: 'pinyin-app', version: 1 }
  for (const k of DB_KEYS) out[k] = await load(k)
  return out
}

/** Revive ISO date strings in FSRS cards after JSON round-trips. */
function reviveCards(cards: Record<string, Card>): Record<string, Card> {
  const out: Record<string, Card> = {}
  for (const [k, c] of Object.entries(cards)) {
    out[k] = { ...c, due: new Date(c.due), last_review: c.last_review ? new Date(c.last_review) : undefined }
  }
  return out
}

export async function importAll(data: Record<string, unknown>): Promise<void> {
  if (data.app !== 'pinyin-app') throw new Error('Not a pinyin-app backup')
  for (const k of DB_KEYS) {
    if (data[k] === undefined) continue
    let v = data[k] as DbShape[typeof k]
    if (k === 'cards') v = reviveCards(v as Record<string, Card>) as DbShape[typeof k]
    await save(k, v, false)
  }
}
