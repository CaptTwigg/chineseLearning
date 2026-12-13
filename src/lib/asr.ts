/** Microphone capture + speech recognition (on-device sherpa-onnx worker, or browser cloud recognition). */
import { pinyin as toPinyin } from 'pinyin-pro'
import { canonical, compareSyllables, parseSyl, type SylResult } from './pinyin'

export const DEFAULT_ASR_BASE = 'https://huggingface.co/spaces/k2-fsa/web-assembly-vad-asr-sherpa-onnx-zh-zipformer-ctc/resolve/main'
const DATA_FILE = 'sherpa-onnx-wasm-main-vad-asr.data'
export const ASR_DOWNLOAD_MB = 380

// ---------- Recording ----------

export interface Recording {
  samples: Float32Array // mono, 16 kHz
  sampleRate: 16000
  durationSec: number
}

export interface RecordHandle {
  stop: () => void
  done: Promise<Recording>
  /** 0..1 live input level, for a meter */
  level: () => number
}

/**
 * Record one utterance. Stops automatically after ~1.2 s of silence once speech was heard,
 * after maxSec, or when stop() is called.
 */
export async function recordUtterance(maxSec = 8): Promise<RecordHandle> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  const ctx = new AudioContext()
  const src = ctx.createMediaStreamSource(stream)
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 1024
  src.connect(analyser)
  // ScriptProcessor is deprecated but universally supported and fine for short clips.
  const proc = ctx.createScriptProcessor(4096, 1, 1)
  const chunks: Float32Array[] = []
  proc.onaudioprocess = (e) => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)))
  src.connect(proc)
  proc.connect(ctx.destination)

  const buf = new Float32Array(analyser.fftSize)
  let lvl = 0
  let heard = false
  let silentSince = 0
  const t0 = performance.now()
  let finish: () => void = () => {}
  const stopped = new Promise<void>((r) => (finish = r))
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(buf)
    let s = 0
    for (const v of buf) s += v * v
    const rms = Math.sqrt(s / buf.length)
    lvl = Math.min(1, rms * 8)
    const now = performance.now()
    if (rms > 0.02) {
      heard = true
      silentSince = 0
    } else if (heard) {
      silentSince ||= now
      if (now - silentSince > 1200) finish()
    }
    if (now - t0 > maxSec * 1000) finish()
  }, 50)

  const done = stopped.then(async () => {
    clearInterval(timer)
    proc.disconnect()
    src.disconnect()
    stream.getTracks().forEach((t) => t.stop())
    const sr = ctx.sampleRate
    await ctx.close()
    const len = chunks.reduce((n, c) => n + c.length, 0)
    const all = new Float32Array(len)
    let off = 0
    for (const c of chunks) { all.set(c, off); off += c.length }
    const samples = trimSilence(await resampleTo16k(all, sr))
    return { samples, sampleRate: 16000 as const, durationSec: samples.length / 16000 }
  })
  return { stop: finish, done, level: () => lvl }
}

export async function resampleTo16k(x: Float32Array, sr: number): Promise<Float32Array> {
  if (sr === 16000 || x.length === 0) return x
  const len = Math.max(1, Math.round((x.length * 16000) / sr))
  const off = new OfflineAudioContext(1, len, 16000)
  const b = off.createBuffer(1, x.length, sr)
  b.copyToChannel(new Float32Array(x), 0)
  const s = off.createBufferSource()
  s.buffer = b
  s.connect(off.destination)
  s.start()
  return (await off.startRendering()).getChannelData(0)
}

/** Decode an audio file (e.g. reference mp3) to 16 kHz mono samples. */
export async function decodeToSamples(url: string): Promise<Float32Array> {
  const data = await (await fetch(url)).arrayBuffer()
  const ctx = new OfflineAudioContext(1, 1, 16000)
  const audio = await ctx.decodeAudioData(data)
  return trimSilence(await resampleTo16k(audio.getChannelData(0), audio.sampleRate))
}

function trimSilence(x: Float32Array, thr = 0.01, padSec = 0.15): Float32Array {
  let a = 0
  let b = x.length - 1
  while (a < x.length && Math.abs(x[a]) < thr) a++
  while (b > a && Math.abs(x[b]) < thr) b--
  if (a >= b) return x
  const pad = Math.round(padSec * 16000)
  return x.slice(Math.max(0, a - pad), Math.min(x.length, b + pad))
}

// ---------- On-device recognition (worker) ----------

type WorkerMsg =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'loading' }
  | { type: 'ready' }
  | { type: 'result'; id: number; text: string }
  | { type: 'error'; id?: number; message: string }

let worker: Worker | null = null
let ready: Promise<void> | null = null
let nextId = 1
const pending = new Map<number, { resolve: (t: string) => void; reject: (e: Error) => void }>()

export type ModelProgress = (p: { loaded: number; total: number; phase: 'download' | 'loading' }) => void

/** Download (first time) and initialise the on-device model. Safe to call repeatedly. */
export function ensureLocalModel(onProgress?: ModelProgress, base = DEFAULT_ASR_BASE): Promise<void> {
  if (ready) return ready
  worker = new Worker(`${import.meta.env.BASE_URL}asr-worker.js`)
  ready = new Promise<void>((resolve, reject) => {
    worker!.onmessage = (e: MessageEvent<WorkerMsg>) => {
      const m = e.data
      if (m.type === 'progress') onProgress?.({ loaded: m.loaded, total: m.total, phase: 'download' })
      else if (m.type === 'loading') onProgress?.({ loaded: 1, total: 1, phase: 'loading' })
      else if (m.type === 'ready') resolve()
      else if (m.type === 'result') {
        pending.get(m.id)?.resolve(m.text)
        pending.delete(m.id)
      } else if (m.type === 'error') {
        if (m.id && pending.has(m.id)) {
          pending.get(m.id)!.reject(new Error(m.message))
          pending.delete(m.id)
        } else reject(new Error(m.message))
      }
    }
    worker!.onerror = (e) => reject(new Error(e.message || 'ASR worker failed'))
  })
  ready.catch(() => {
    worker?.terminate()
    worker = null
    ready = null
  })
  worker.postMessage({ type: 'init', base })
  return ready
}

/** Whether the model files are already in the Cache API (no download needed). */
export async function isLocalModelCached(base = DEFAULT_ASR_BASE): Promise<boolean> {
  if (!('caches' in window)) return false
  const c = await caches.open('asr-v1')
  return !!(await c.match(`${base}/${DATA_FILE}`))
}

export async function deleteLocalModel(): Promise<void> {
  worker?.terminate()
  worker = null
  ready = null
  await caches.delete('asr-v1')
}

export async function recognizeLocal(rec: Recording): Promise<string> {
  await ensureLocalModel()
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    worker!.postMessage({ type: 'recognize', id, samples: rec.samples })
  })
}

// ---------- Cloud recognition (Web Speech API) ----------

interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

function SR(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as Record<string, unknown>
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => SpeechRecognitionLike) | null
}

export const cloudAvailable = () => !!SR()

/** Start browser speech recognition; resolves with alternatives (best first). */
export function recognizeCloud(): { done: Promise<string[]>; stop: () => void } {
  const Ctor = SR()
  if (!Ctor) return { done: Promise.reject(new Error('Speech recognition is not supported in this browser')), stop: () => {} }
  const r = new Ctor()
  r.lang = 'zh-CN'
  r.interimResults = false
  r.maxAlternatives = 5
  const done = new Promise<string[]>((resolve, reject) => {
    let got: string[] = []
    r.onresult = (e) => {
      const res = e.results[0]
      got = Array.from({ length: res.length }, (_, i) => res[i].transcript)
    }
    r.onerror = (e) => (e.error === 'no-speech' ? resolve([]) : reject(new Error(e.error)))
    r.onend = () => resolve(got)
  })
  r.start()
  return { done, stop: () => r.stop() }
}

// ---------- Matching recognised text against a target ----------

/** Recognised Chinese text -> numbered pinyin syllables (citation tones, neutral = 5). */
export function textToSyllables(text: string): string[] {
  const han = [...text].filter((c) => /\p{Script=Han}/u.test(c)).join('')
  if (!han) return []
  return (toPinyin(han, { toneType: 'num', type: 'array', toneSandhi: false, v: true }) as string[]).map((s) => {
    const m = /^([a-zü]+)(\d)?$/.exec(s)
    if (!m) return s
    return canonical(m[1].replace('ü', 'v') + (m[2] && m[2] !== '0' ? m[2] : '5'))
  })
}

/**
 * Align recognised syllables to target syllables (edit distance on toneless bases)
 * and return one result per target syllable.
 */
export function alignSyllables(target: string[], given: string[]): SylResult[] {
  const base = (s: string) => parseSyl(canonical(s)).base
  const n = target.length
  const m = given.length
  const D = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)))
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) {
      const sub = base(target[i - 1]) === base(given[j - 1]) ? 0 : 1
      D[i][j] = Math.min(D[i - 1][j - 1] + sub, D[i - 1][j] + 1, D[i][j - 1] + 1)
    }
  const match: (string | undefined)[] = Array(n).fill(undefined)
  let i = n
  let j = m
  while (i > 0 && j > 0) {
    const sub = base(target[i - 1]) === base(given[j - 1]) ? 0 : 1
    if (D[i][j] === D[i - 1][j - 1] + sub) { match[i - 1] = given[j - 1]; i--; j-- }
    else if (D[i][j] === D[i - 1][j] + 1) i--
    else j--
  }
  return target.map((t, k) => (match[k] ? compareSyllables([t], [match[k]!])[0] : { target: t, initialOk: false, finalOk: false, toneOk: false }))
}

/** Score recognised text (or alternatives) against an item's hanzi/pinyin; picks the best alternative. */
export function matchRecognition(alternatives: string[], targetPinyin: string, targetHanzi: string): { text: string; results: SylResult[]; exact: boolean } {
  const target = targetPinyin.split(' ')
  const strip = (s: string) => s.replace(/[^\p{Script=Han}]/gu, '')
  let best = { text: alternatives[0] ?? '', results: alignSyllables(target, []), exact: false }
  let bestScore = -1
  for (const alt of alternatives) {
    const exact = strip(alt) === strip(targetHanzi) && !!strip(alt)
    const results = exact ? target.map((t) => ({ target: t, given: t, initialOk: true, finalOk: true, toneOk: true })) : alignSyllables(target, textToSyllables(alt))
    const score = results.reduce((s, r) => s + (r.initialOk ? 1 : 0) + (r.finalOk ? 1 : 0) + (r.toneOk ? 1 : 0), 0)
    if (score > bestScore) { bestScore = score; best = { text: alt, results, exact } }
  }
  return best
}
