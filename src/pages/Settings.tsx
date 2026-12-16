import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { PinyinText } from '../components/PinyinText'
import { ProgressBar } from '../components/ProgressBar'
import { ASR_DOWNLOAD_MB, deleteLocalModel, ensureLocalModel, isLocalModelCached } from '../lib/asr'
import { speak } from '../lib/audio'
import { exportAll, importAll, load, save, today, update, useDb } from '../lib/db'
import { serverSyncAvailable, syncNow } from '../lib/sync'
import type { FamilyMember, Profile, Settings, VoiceId } from '../types'

const BLANK_MEMBER: FamilyMember = { name: '', relation: '', address: '' }
const ASR_OPTIONS: { id: Settings['asrMode']; label: string }[] = [
  { id: 'local', label: `On-device (private, works offline, ~${ASR_DOWNLOAD_MB} MB one-time download)` },
  { id: 'cloud', label: 'Browser cloud (Chrome/Edge; no download, needs internet)' },
]

function AsrModelControl() {
  const [state, setState] = useState<'checking' | 'absent' | 'cached' | 'busy'>('checking')
  const [pct, setPct] = useState(0)
  const [err, setErr] = useState('')
  useEffect(() => {
    isLocalModelCached().then((c) => setState(c ? 'cached' : 'absent'))
  }, [])
  const download = () => {
    setErr('')
    setState('busy')
    ensureLocalModel((p) => p.phase === 'download' && p.total && setPct(p.loaded / p.total))
      .then(() => setState('cached'))
      .catch((e: Error) => {
        setErr(e.message)
        setState('absent')
      })
  }
  return (
    <div style={{ marginTop: '0.6rem' }}>
      {state === 'checking' ? <p className="small muted">Checking model…</p> : null}
      {state === 'cached' ? (
        <div className="row">
          <span className="ok small">✓ Speech model downloaded</span>
          <span className="spacer" />
          <button type="button" className="small" onClick={() => deleteLocalModel().then(() => setState('absent'))}>Delete model</button>
        </div>
      ) : null}
      {state === 'absent' ? <button type="button" className="btn-block" onClick={download}>Download speech model now</button> : null}
      {state === 'busy' ? <ProgressBar value={pct} label={`Downloading speech model ${Math.round(pct * 100)}%`} /> : null}
      {err ? <p className="bad small">{err}</p> : null}
    </div>
  )
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)))

interface NumberFieldProps {
  id: string
  label: string
  value: number
  min: number
  max: number
  onValue: (n: number) => void
}

/** Number input: accepts any typed number while editing, clamps to [min, max] on blur. */
function NumberField({ id, label, value, min, max, onValue }: NumberFieldProps) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        onChange={(e) => {
          const n = e.target.valueAsNumber
          if (!Number.isNaN(n)) onValue(n)
        }}
        onBlur={() => onValue(clamp(value, min, max))}
      />
    </div>
  )
}

export default function Settings() {
  const [storedSettings] = useDb('settings')
  const [storedProfile] = useDb('profile')
  const [usage] = useDb('aiUsage')
  // Local drafts keep text inputs responsive; IndexedDB writes are async and would make typing lag.
  const [cfg, setCfg] = useState<Settings | null>(null)
  const [prof, setProf] = useState<Profile | null>(null)
  const [msg, setMsg] = useState('')
  const [syncing, setSyncing] = useState(false)
  const [serverSync, setServerSync] = useState(false)
  useEffect(() => void serverSyncAvailable().then(setServerSync), [])

  // Seed drafts once the stored values load (setState during render, not in an effect).
  if (storedSettings && !cfg) setCfg(storedSettings)
  if (storedProfile && !prof) setProf(storedProfile)

  function editSettings(fn: (v: Settings) => Settings) {
    setCfg((prev) => (prev ? fn(prev) : prev))
    void update('settings', fn)
  }

  function editProfile(fn: (v: Profile) => Profile) {
    setProf((prev) => (prev ? fn(prev) : prev))
    void update('profile', fn)
  }

  if (!cfg || !prof) {
    return (
      <div>
        <div className="topbar">
          <Link to="/" className="btn" aria-label="Back">
            ‹
          </Link>
          <h1>Settings</h1>
        </div>
        <p className="muted">Loading…</p>
      </div>
    )
  }

  // Each setter captures its value before the async updater runs.
  const setField = <K extends keyof Settings>(key: K, value: Settings[K]) => editSettings((v) => ({ ...v, [key]: value }))
  const setAi = (patch: Partial<Settings['ai']>) => editSettings((v) => ({ ...v, ai: { ...v.ai, ...patch } }))
  const setGist = (patch: Partial<Settings['gist']>) => editSettings((v) => ({ ...v, gist: { ...v.gist, ...patch } }))
  const setProfileField = (key: 'myName' | 'partnerName', value: string) => editProfile((v) => ({ ...v, [key]: value }))
  const setMember = (i: number, patch: Partial<FamilyMember>) =>
    editProfile((v) => ({ ...v, members: v.members.map((m, j) => (j === i ? { ...m, ...patch } : m)) }))

  const usedToday = usage && usage.day === today() ? usage.tokens : 0
  const lastSync = cfg.gist.lastSync ? new Date(cfg.gist.lastSync).toLocaleString() : 'never'

  async function runSync() {
    setSyncing(true)
    try {
      const m = await syncNow()
      setCfg(await load('settings'))
      setProf(await load('profile'))
      setMsg(m)
    } catch (e) {
      setMsg(`Sync failed: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setSyncing(false)
    }
  }

  async function exportBackup() {
    try {
      const data = await exportAll()
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `pinyin-backup-${today()}.json`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setMsg('Backup downloaded.')
    } catch (e) {
      setMsg(`Export failed: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  async function importBackup(file: File) {
    try {
      const data: unknown = JSON.parse(await file.text())
      if (typeof data !== 'object' || data === null) throw new Error('Not a backup file')
      if (!confirm('Importing replaces your current progress, settings and family profile. Continue?')) return
      await importAll(data as Record<string, unknown>)
      alert('Backup imported. The app will reload.')
      location.reload()
    } catch (e) {
      setMsg(`Import failed: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  async function resetProgress() {
    if (!confirm('Erase all practice history, review schedule and streak? Settings and family profile are kept.')) return
    await save('cards', {})
    await save('log', [])
    await save('practice', {})
    setMsg('Progress reset.')
  }

  return (
    <div>
      <div className="topbar">
        <Link to="/" className="btn" aria-label="Back">
          ‹
        </Link>
        <h1>Settings</h1>
      </div>
      {msg ? (
        <p className="feedback" role="status">
          {msg}
        </p>
      ) : null}

      <section className="card">
        <h2>Practice</h2>
        <div className="field">
          <label htmlFor="voice">Voice</label>
          <div className="row">
            <select id="voice" value={cfg.voice} onChange={(e) => setField('voice', e.target.value as VoiceId)} style={{ flex: 1 }}>
              <option value="f">Female (Xiaoxiao)</option>
              <option value="m">Male (Yunxi)</option>
            </select>
            <button type="button" onClick={() => void speak('你好，很高兴认识你')}>
              Preview
            </button>
          </div>
        </div>
        <NumberField id="minutes" label="Daily practice goal (minutes, 5–60)" value={cfg.dailyMinutes} min={5} max={60} onValue={(n) => setField('dailyMinutes', n)} />
        <NumberField id="new-per-day" label="New items per day (0–30)" value={cfg.newPerDay} min={0} max={30} onValue={(n) => setField('newPerDay', n)} />
        <label className="check">
          <input type="checkbox" checked={cfg.showEnglish} onChange={(e) => setField('showEnglish', e.target.checked)} />
          Show English meanings
        </label>
      </section>

      <section className="card">
        <h2>Speech recognition</h2>
        <p className="small muted">On-device keeps your voice private but downloads a model once. Browser cloud is lighter but sends audio to Google.</p>
        {ASR_OPTIONS.map((o) => (
          <label key={o.id} className="check">
            <input type="radio" name="asr" value={o.id} checked={cfg.asrMode === o.id} onChange={() => setField('asrMode', o.id)} />
            {o.label}
          </label>
        ))}
        {cfg.asrMode === 'local' ? <AsrModelControl /> : null}
      </section>

      <section className="card">
        <h2>Family profile</h2>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="my-name">My name</label>
            <input id="my-name" value={prof.myName} onChange={(e) => setProfileField('myName', e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="partner-name">Partner's name</label>
            <input id="partner-name" value={prof.partnerName} onChange={(e) => setProfileField('partnerName', e.target.value)} />
          </div>
        </div>

        <h3>Family members</h3>
        <p className="small muted">Address is how you call them in Mandarin, as pinyin with tone numbers (e.g. a1 yi2).</p>
        {prof.members.map((m, i) => (
          <div key={i} className="member">
            <div className="grid-2">
              <div className="field">
                <label htmlFor={`member-${i}-name`}>Name</label>
                <input id={`member-${i}-name`} value={m.name} onChange={(e) => setMember(i, { name: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor={`member-${i}-relation`}>Relation</label>
                <input id={`member-${i}-relation`} value={m.relation} onChange={(e) => setMember(i, { relation: e.target.value })} />
              </div>
            </div>
            <div className="field">
              <label htmlFor={`member-${i}-address`}>Address (pinyin, tone numbers)</label>
              <input id={`member-${i}-address`} placeholder="a1 yi2" value={m.address ?? ''} onChange={(e) => setMember(i, { address: e.target.value })} />
              {m.address?.trim() ? (
                <div style={{ marginTop: '0.3rem' }}>
                  <PinyinText pinyin={m.address} size="md" />
                </div>
              ) : null}
            </div>
            <button type="button" onClick={() => editProfile((v) => ({ ...v, members: v.members.filter((_, j) => j !== i) }))}>
              Remove {m.name || 'member'}
            </button>
          </div>
        ))}
        <button type="button" className="btn-block" style={{ marginTop: '0.8rem' }} onClick={() => editProfile((v) => ({ ...v, members: [...v.members, { ...BLANK_MEMBER }] }))}>
          + Add family member
        </button>
      </section>

      <section className="card">
        <h2>AI (optional)</h2>
        <p className="small muted">
          Used for role-play chat and tips. Your key stays in this browser. Any OpenAI-compatible endpoint works (OpenAI, OpenRouter, Groq…). Cheap models like gpt-4o-mini are plenty.
        </p>
        <div className="field">
          <label htmlFor="ai-base">Base URL</label>
          <input id="ai-base" value={cfg.ai.baseUrl} onChange={(e) => setAi({ baseUrl: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="ai-key">API key</label>
          <input id="ai-key" type="password" autoComplete="off" value={cfg.ai.apiKey} onChange={(e) => setAi({ apiKey: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="ai-model">Model</label>
          <input id="ai-model" value={cfg.ai.model} onChange={(e) => setAi({ model: e.target.value })} />
        </div>
        <NumberField id="ai-cap" label="Daily token cap" value={cfg.ai.dailyTokenCap} min={0} max={10_000_000} onValue={(n) => setAi({ dailyTokenCap: n })} />
        <p className="small muted">
          Used today: {usedToday.toLocaleString()} / {cfg.ai.dailyTokenCap.toLocaleString()} tokens
        </p>
      </section>

      <section className="card">
        <h2>Sync</h2>
        {serverSync ? (
          <p className="small muted">Progress saves to this server automatically (on open, after changes and every minute).</p>
        ) : (
          <>
            <p className="small muted">
              This host has no sync storage, so use a GitHub Gist: create a fine-grained token with Gists read/write. Leave Gist ID empty to create one on first sync.
            </p>
            <div className="field">
              <label htmlFor="gist-token">GitHub token</label>
              <input id="gist-token" type="password" autoComplete="off" value={cfg.gist.token} onChange={(e) => setGist({ token: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="gist-id">Gist ID</label>
              <input id="gist-id" autoComplete="off" value={cfg.gist.gistId} onChange={(e) => setGist({ gistId: e.target.value })} />
            </div>
          </>
        )}
        <p className="small muted">Last sync: {lastSync}</p>
        <button type="button" disabled={(!serverSync && !cfg.gist.token) || syncing} onClick={() => void runSync()}>
          {syncing ? 'Syncing…' : 'Sync now'}
        </button>
      </section>

      <section className="card">
        <h2>Backup</h2>
        <p className="small muted">Download everything as a JSON file, or restore from one.</p>
        <div className="stack">
          <button type="button" className="btn-block" onClick={() => void exportBackup()}>
            Export backup
          </button>
          <div className="field">
            <label htmlFor="import-file">Import backup</label>
            <input
              id="import-file"
              type="file"
              accept="application/json,.json"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void importBackup(file)
              }}
            />
          </div>
        </div>
      </section>

      <section className="card">
        <h2>Danger zone</h2>
        <p className="small muted">Erases practice history, review schedule and streak. Settings and family profile are kept.</p>
        <button type="button" onClick={() => void resetProgress()} style={{ color: 'var(--bad)' }}>
          Reset progress
        </button>
      </section>
    </div>
  )
}

