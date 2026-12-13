import type { Item, VoiceId } from '../types'
import { load } from './db'

const base = import.meta.env.BASE_URL
let current: HTMLAudioElement | null = null
let available: Set<string> | null = null

export function stop() {
  current?.pause()
  current = null
  if ('speechSynthesis' in window) speechSynthesis.cancel()
}

function playUrl(url: string, rate = 1): Promise<void> {
  stop()
  return new Promise((resolve, reject) => {
    const a = new Audio(url)
    a.playbackRate = rate
    current = a
    a.onended = () => resolve()
    a.onerror = () => reject(new Error('audio failed: ' + url))
    a.play().catch(reject)
  })
}

export function audioUrl(item: Item, voice: VoiceId, slow = false): string {
  return `${base}audio/${voice}/${item.id}${slow ? '_slow' : ''}.mp3`
}

export function syllableUrl(syl: string, voice: VoiceId): string {
  return `${base}audio/${voice}/syl/${syl}.mp3`
}

/** Syllable+tone combos that have recorded audio (e.g. "ma3"). */
export async function availableSyllables(): Promise<Set<string>> {
  if (available) return available
  try {
    const r = await fetch(`${base}audio/syllables.json`)
    available = new Set((await r.json()) as string[])
  } catch {
    available = new Set()
  }
  return available
}

let zhVoice: SpeechSynthesisVoice | null | undefined
function pickZhVoice(): SpeechSynthesisVoice | null {
  if (zhVoice !== undefined) return zhVoice
  const voices = speechSynthesis.getVoices()
  zhVoice = voices.find((v) => v.lang === 'zh-CN' && /natural|online/i.test(v.name)) ?? voices.find((v) => v.lang.startsWith('zh-CN')) ?? voices.find((v) => v.lang.startsWith('zh')) ?? null
  return zhVoice
}

/** Browser TTS fallback (used for AI text and custom phrases). */
export function speak(text: string, rate = 0.9): Promise<void> {
  stop()
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) return resolve()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'zh-CN'
    u.rate = rate
    const v = pickZhVoice()
    if (v) u.voice = v
    u.onend = () => resolve()
    u.onerror = () => resolve()
    speechSynthesis.speak(u)
  })
}

/** Play an item: pre-generated neural audio when available, browser TTS otherwise. */
export async function playItem(item: Item, opts: { slow?: boolean; voice?: VoiceId } = {}): Promise<void> {
  const voice = opts.voice ?? (await load('settings')).voice
  if (item.custom) {
    if (item.hanzi) return speak(item.hanzi, opts.slow ? 0.6 : 0.9)
    // Pinyin-only custom phrase: stitch the recorded syllable clips.
    for (const s of item.pinyin.split(' ')) await playSyllable(s.replace(/5$/, '1'), voice).catch(() => {})
    return
  }
  try {
    await playUrl(audioUrl(item, voice, opts.slow))
  } catch {
    await speak(item.hanzi, opts.slow ? 0.6 : 0.9)
  }
}

export async function playSyllable(syl: string, voice?: VoiceId): Promise<void> {
  const v = voice ?? (await load('settings')).voice
  await playUrl(syllableUrl(syl, v))
}
