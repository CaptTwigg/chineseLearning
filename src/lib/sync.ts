import type { Card } from 'ts-fsrs'
import type { Item, ReviewLogEntry, Settings } from '../types'
import { exportAll, importAll, load, onLocalChange, save, today, type DbShape } from './db'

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

const base = import.meta.env.BASE_URL
let serverProbe: Promise<boolean> | null = null

/** True when the app is served by its own container, which stores progress on a volume. */
export function serverSyncAvailable(): Promise<boolean> {
  serverProbe ??= fetch(`${base}api/health`, { cache: 'no-store' })
    .then(async (r) => r.ok && (await r.text()).trim() === 'pinyin-sync')
    .catch(() => false)
  return serverProbe
}

/** Merge into the local DB, keeping this device's secrets and any edits made while the sync was in flight. */
async function applyMerged(merged: Snapshot, gist: Settings['gist']) {
  const keep = (await load('settings')) as Settings
  const latest = merge((await exportAll()) as Snapshot, merged)
  const s = (latest.settings ?? keep) as Settings
  await importAll({ ...latest, app: 'pinyin-app', settings: { ...s, ai: { ...s.ai, apiKey: keep.ai.apiKey }, gist } })
  await save('updatedAt', latest.updatedAt ?? new Date().toISOString(), false)
}

async function syncServer(): Promise<string> {
  const url = `${base}api/state.json`
  const local = (await exportAll()) as Snapshot
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok && res.status !== 404) throw new Error(`Server error ${res.status}`)
  const merged = res.ok ? merge(local, (await res.json()) as Snapshot) : local

  const settings = await load('settings')
  const body = JSON.stringify({ ...merged, app: 'pinyin-app', version: 1, settings: stripSecrets((merged.settings ?? settings) as Settings) })
  const put = (u: string) => fetch(u, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body })
  const saved = await put(url)
  if (!saved.ok) throw new Error(`Server refused save (${saved.status})`)
  // One backup per day, so a bad merge can be rolled back from the volume.
  const day = today()
  if (localStorage.getItem('pinyin-backup-day') !== day && (await put(`${base}api/backup-${day}.json`)).ok) localStorage.setItem('pinyin-backup-day', day)

  await applyMerged(merged, { ...settings.gist, lastSync: new Date().toISOString() })
  return `Synced to server (${Object.keys(merged.cards ?? {}).length} cards).`
}

let running: Promise<string> | null = null

/** Pull, merge and push (server volume if available, otherwise GitHub Gist). Returns a short status message. */
export function syncNow(): Promise<string> {
  running ??= (async () => ((await serverSyncAvailable()) ? syncServer() : syncGist()))().finally(() => {
    running = null
  })
  return running
}

let autoStarted = false

/** Background sync to the server volume: on start, shortly after changes, every minute and when the app is hidden. */
export async function startAutoSync(onError: (msg: string) => void = console.warn) {
  if (autoStarted || !(await serverSyncAvailable())) return
  autoStarted = true
  const run = () => void syncNow().catch((e) => onError(e instanceof Error ? e.message : String(e)))
  let timer: ReturnType<typeof setTimeout> | undefined
  onLocalChange(() => {
    clearTimeout(timer)
    timer = setTimeout(run, 5000)
  })
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && run())
  setInterval(() => document.visibilityState === 'visible' && run(), 60_000)
  run()
}

async function syncGist(): Promise<string> {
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

  await applyMerged(merged, { token, gistId, lastSync: new Date().toISOString() })
  return `Synced (${Object.keys(merged.cards ?? {}).length} cards).`
}
