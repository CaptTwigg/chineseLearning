import type { Card } from 'ts-fsrs'
import type { Item, ReviewLogEntry, Settings } from '../types'
import { exportAll, importAll, load, save, type DbShape } from './db'

type Snapshot = Partial<DbShape> & { app?: string; version?: number }

const FILE = 'pinyin-app-sync.json'
const API = 'https://api.github.com/gists'

/** Never upload credentials to the gist. */
function stripSecrets(s: Settings): Settings {
  return { ...s, ai: { ...s.ai, apiKey: '' }, gist: { token: '', gistId: s.gist.gistId, lastSync: s.gist.lastSync } }
}

const time = (c: Card) => (c.last_review ? new Date(c.last_review).getTime() : 0)

/** Merge two snapshots: union of history, the most recently reviewed card wins, newer profile/settings win. */
export function merge(local: Snapshot, remote: Snapshot): Snapshot {
  const localNewer = (local.updatedAt ?? '') >= (remote.updatedAt ?? '')
  const cards: Record<string, Card> = { ...(remote.cards ?? {}) }
  for (const [k, c] of Object.entries(local.cards ?? {})) if (!cards[k] || time(c) >= time(cards[k])) cards[k] = c

  const logKey = (e: ReviewLogEntry) => `${e.t}|${e.itemId}|${e.skill}`
  const logMap = new Map<string, ReviewLogEntry>()
  for (const e of [...(remote.log ?? []), ...(local.log ?? [])]) logMap.set(logKey(e), e)
  const log = [...logMap.values()].sort((a, b) => a.t.localeCompare(b.t))

  const practice: Record<string, number> = { ...(remote.practice ?? {}) }
  for (const [d, s] of Object.entries(local.practice ?? {})) practice[d] = Math.max(practice[d] ?? 0, s)

  // Phrases: union by id; deletions only propagate from the newer side.
  const newer = localNewer ? local : remote
  const older = localNewer ? remote : local
  const phrases = new Map<string, Item>((newer.myPhrases ?? []).map((p) => [p.id, p]))
  const newerIds = new Set(phrases.keys())
  const newerTime = new Date(newer.updatedAt ?? 0).getTime()
  for (const p of older.myPhrases ?? []) {
    // keep phrases from the older side only if created after the newer side's last change (id = mine-<base36 ms>)
    const created = parseInt(p.id.replace(/^mine-/, ''), 36)
    if (!newerIds.has(p.id) && created > newerTime) phrases.set(p.id, p)
  }

  const au = local.aiUsage && remote.aiUsage ? (local.aiUsage.totalTokens >= remote.aiUsage.totalTokens ? local.aiUsage : remote.aiUsage) : (local.aiUsage ?? remote.aiUsage)

  return {
    ...remote,
    ...local,
    profile: newer.profile ?? older.profile,
    settings: newer.settings ?? older.settings,
    cards,
    log,
    practice,
    myPhrases: [...phrases.values()],
    aiUsage: au,
    updatedAt: new Date().toISOString(),
  }
}

async function gh(token: string, url: string, init: RequestInit = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  })
  if (!res.ok) throw new Error(res.status === 401 ? 'GitHub token rejected (401).' : res.status === 404 ? 'Gist not found (404). Check the Gist ID and token permissions.' : `GitHub error ${res.status}`)
  return res.json()
}

/** Pull, merge and push. Returns a short status message. */
export async function syncNow(): Promise<string> {
  const settings = await load('settings')
  const { token } = settings.gist
  let { gistId } = settings.gist
  if (!token) throw new Error('Add a GitHub token first.')

  const local = (await exportAll()) as Snapshot
  let merged = local
  if (gistId) {
    const gist = (await gh(token, `${API}/${gistId}`)) as { files: Record<string, { content?: string; truncated?: boolean; raw_url?: string }> }
    const f = gist.files[FILE]
    if (f) {
      const text = f.truncated && f.raw_url ? await (await fetch(f.raw_url)).text() : (f.content ?? '{}')
      merged = merge(local, JSON.parse(text) as Snapshot)
    }
  }

  const upload = { ...merged, app: 'pinyin-app', version: 1, settings: stripSecrets((merged.settings ?? settings) as Settings) }
  const body = JSON.stringify({ description: 'Pinyin Ear & Voice progress', public: false, files: { [FILE]: { content: JSON.stringify(upload) } } })
  if (gistId) await gh(token, `${API}/${gistId}`, { method: 'PATCH', body })
  else gistId = ((await gh(token, API, { method: 'POST', body })) as { id: string }).id

  // Keep this device's secrets; take everything else from the merge.
  const now = new Date().toISOString()
  const keep = (await load('settings')) as Settings
  const remoteSettings = (merged.settings ?? keep) as Settings
  await importAll({ ...merged, app: 'pinyin-app', settings: { ...remoteSettings, ai: { ...remoteSettings.ai, apiKey: keep.ai.apiKey }, gist: { token, gistId, lastSync: now } } })
  await save('updatedAt', merged.updatedAt ?? now, false)
  return `Synced (${Object.keys(merged.cards ?? {}).length} cards).`
}
