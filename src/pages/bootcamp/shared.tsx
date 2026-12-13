import { useEffect, useState } from 'react'
import { availableSyllables, stop } from '../../lib/audio'
import { addPracticeSeconds } from '../../lib/db'
import { parseSyl } from '../../lib/pinyin'

const CONTOUR: Record<number, string> = {
  1: 'M3 7 H37',
  2: 'M5 19 L35 5',
  3: 'M3 6 Q10 22 20 20 T37 5',
  4: 'M4 4 L36 20',
}

/** Pitch contour: 1 flat high, 2 rising, 3 dip, 4 falling; neutral (5) is a short dot. */
export function ToneContour({ tone, width = 56 }: { tone: number; width?: number }) {
  return (
    <svg className={`tone-${tone}`} width={width} height={width * 0.6} viewBox="0 0 40 24" aria-hidden="true">
      {tone === 5 ? (
        <circle cx="20" cy="12" r="3.5" fill="currentColor" />
      ) : (
        <path d={CONTOUR[tone]} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      )}
    </svg>
  )
}

/** Numbered syllables that have recorded audio; null while loading. */
export function useAvailable(): Set<string> | null {
  const [avail, setAvail] = useState<Set<string> | null>(null)
  useEffect(() => {
    let alive = true
    availableSyllables().then((s) => {
      if (alive) setAvail(s)
    })
    return () => {
      alive = false
    }
  }, [])
  return avail
}

export function withTones(avail: Set<string>, tones: number[]): string[] {
  return [...avail].filter((s) => tones.includes(parseSyl(s).tone))
}

export function pick<T>(xs: T[]): T {
  return xs[Math.floor(Math.random() * xs.length)]
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Plays `play(q)` whenever the question object changes and returns a replay function.
 * Audio is stopped on unmount so leaving the section never leaves sound playing.
 */
export function useAutoplay<T>(q: T | null, play: (q: T) => Promise<void>): () => void {
  useEffect(() => {
    if (q) play(q).catch(() => {})
  }, [q])
  useEffect(() => () => stop(), [])
  return () => {
    if (q) play(q).catch(() => {})
  }
}

/** Credits the seconds since `since` (capped at 60) to the daily practice goal. */
export function creditSince(since: number) {
  addPracticeSeconds(Math.min(60, (Date.now() - since) / 1000))
}

/** Window-level key listener; ignores typing in fields. `onButton` lets Enter/Space keep native button behaviour. */
export function useKeys(handler: (e: KeyboardEvent, onButton: boolean) => void) {
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (e.ctrlKey || e.metaKey || e.altKey || tag === 'INPUT' || tag === 'TEXTAREA') return
      handler(e, tag === 'BUTTON')
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  })
}
