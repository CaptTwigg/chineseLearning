import { useCallback, useEffect, useRef, useState } from 'react'
import { ProgressBar } from '../../components/ProgressBar'
import {
  ASR_DOWNLOAD_MB,
  cloudAvailable,
  ensureLocalModel,
  isLocalModelCached,
  matchRecognition,
  recognizeCloud,
  recognizeLocal,
  recordUtterance,
  decodeToSamples,
  type RecordHandle,
} from '../../lib/asr'
import { audioUrl } from '../../lib/audio'
import { load, useDb } from '../../lib/db'
import { applySandhi, parseSyl, type SylResult } from '../../lib/pinyin'
import { pitchTrack, scoreTones, type PitchFrame, type ToneScore } from '../../lib/pitch'
import type { Item } from '../../types'

export interface Attempt {
  heard: string // recognised text (internal; never shown as characters)
  results: SylResult[] // per target syllable, from recognition
  exact: boolean
  pitch: ToneScore | null
  you: PitchFrame[] | null
  error?: string
}

const refCache = new Map<string, PitchFrame[] | null>()

/** Reference pitch track from the pre-generated neural audio (null for custom items). */
export async function referenceTrack(item: Item): Promise<PitchFrame[] | null> {
  if (item.custom) return null
  const voice = (await load('settings')).voice
  const key = `${voice}/${item.id}`
  if (!refCache.has(key)) {
    try {
      refCache.set(key, pitchTrack(await decodeToSamples(audioUrl(item, voice)), 16000))
    } catch {
      refCache.set(key, null)
    }
  }
  return refCache.get(key) ?? null
}

/** Record one attempt at an item and analyse it (recognition + pitch). */
export function useSpeechAttempt(item: Item | null) {
  const [settings] = useDb('settings')
  const [state, setState] = useState<'idle' | 'recording' | 'analysing'>('idle')
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [ref, setRef] = useState<PitchFrame[] | null>(null)
  const [level, setLevel] = useState(0)
  const handle = useRef<RecordHandle | null>(null)
  const cloudStop = useRef<(() => void) | null>(null)

  useEffect(() => {
    setAttempt(null)
    setRef(null)
    if (item) referenceTrack(item).then(setRef)
  }, [item])

  const start = useCallback(async () => {
    if (!item || state !== 'idle') return
    setAttempt(null)
    const mode = settings?.asrMode ?? 'local'
    const cloud = mode === 'cloud' ? recognizeCloud() : null
    cloudStop.current = cloud?.stop ?? null
    let rec: RecordHandle | null = null
    try {
      rec = await recordUtterance()
    } catch (e) {
      // Some phones can't share the mic between cloud recognition and recording; pitch is skipped then.
      if (!cloud) {
        setAttempt({ heard: '', results: [], exact: false, pitch: null, you: null, error: micError(e) })
        return
      }
    }
    handle.current = rec
    setState('recording')
    const meter = rec ? setInterval(() => setLevel(rec!.level()), 60) : null
    try {
      const recording = rec ? await rec.done : null
      if (meter) clearInterval(meter)
      cloud?.stop()
      setState('analysing')
      const alts = cloud ? await cloud.done : recording && recording.durationSec > 0.2 ? [await recognizeLocal(recording)] : []
      const m = matchRecognition(alts, item.pinyin, item.hanzi)
      const you = recording ? pitchTrack(recording.samples, 16000) : null
      const tones = applySandhi(item.pinyin.split(' '), item.hanzi).map((s) => parseSyl(s).tone)
      const refTrack = ref ?? (await referenceTrack(item))
      const pitch = you && refTrack ? scoreTones(refTrack, you, tones) : null
      setAttempt({ heard: m.text, results: m.results, exact: m.exact, pitch, you, error: alts.length ? undefined : 'I didn\u2019t catch that. Try again a little louder.' })
    } catch (e) {
      setAttempt({ heard: '', results: [], exact: false, pitch: null, you: null, error: String((e as Error).message ?? e) })
    } finally {
      if (meter) clearInterval(meter)
      handle.current = null
      setLevel(0)
      setState('idle')
    }
  }, [item, ref, settings?.asrMode, state])

  const stop = useCallback(() => {
    handle.current?.stop()
    cloudStop.current?.()
  }, [])

  return { state, attempt, ref, level, start, stop, reset: () => setAttempt(null) }
}

function micError(e: unknown): string {
  const name = (e as { name?: string })?.name
  if (name === 'NotAllowedError') return 'Microphone permission was denied. Allow it in the browser’s site settings.'
  if (name === 'NotFoundError') return 'No microphone found.'
  return 'Could not start the microphone: ' + String((e as Error)?.message ?? e)
}

/** Ensures the selected recogniser is usable; for on-device mode offers the one-time model download. */
export function AsrGate({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useDb('settings')
  const [status, setStatus] = useState<'checking' | 'need' | 'downloading' | 'loading' | 'ready' | 'error'>('checking')
  const [progress, setProgress] = useState(0)
  const [err, setErr] = useState('')

  const boot = useCallback(() => {
    setStatus('loading')
    ensureLocalModel((p) => {
      if (p.phase === 'download') {
        setStatus('downloading')
        setProgress(p.total ? p.loaded / p.total : 0)
      } else setStatus('loading')
    })
      .then(() => setStatus('ready'))
      .catch((e: Error) => {
        setErr(e.message)
        setStatus('error')
      })
  }, [])

  useEffect(() => {
    if (!settings || settings.asrMode !== 'local') return
    isLocalModelCached().then((cached) => (cached ? boot() : setStatus('need')))
  }, [settings, boot])

  if (!settings) return null
  if (settings.asrMode === 'cloud') {
    if (!cloudAvailable()) return <p className="feedback bad">This browser has no built-in speech recognition. Switch to on-device recognition in Settings, or use Chrome.</p>
    return <>{children}</>
  }
  if (status === 'ready') return <>{children}</>
  const useCloud = cloudAvailable() ? (
    <button className="btn-block" onClick={() => setSettings({ ...settings, asrMode: 'cloud' })}>Use browser (cloud) recognition instead</button>
  ) : null
  return (
    <section className="card">
      <h2>Speech recognition</h2>
      {status === 'checking' ? <p className="muted">Checking…</p> : null}
      {status === 'need' ? (
        <>
          <p>On-device recognition keeps your voice private and works offline. It needs a one-time download of about {ASR_DOWNLOAD_MB} MB. Use Wi-Fi.</p>
          <div className="stack">
            <button className="btn-primary btn-block" onClick={boot}>Download speech model</button>
            {useCloud}
          </div>
        </>
      ) : null}
      {status === 'downloading' ? (
        <>
          <p>Downloading speech model… {Math.round(progress * 100)}%</p>
          <ProgressBar value={progress} label="Model download" />
          <p className="small muted">You can keep using other parts of the app meanwhile.</p>
        </>
      ) : null}
      {status === 'loading' ? <p>Starting the speech model… (this takes a few seconds)</p> : null}
      {status === 'error' ? (
        <>
          <p className="bad">Couldn’t start on-device recognition: {err}</p>
          <div className="stack">
            <button className="btn-block" onClick={boot}>Try again</button>
            {useCloud}
          </div>
        </>
      ) : null}
    </section>
  )
}
