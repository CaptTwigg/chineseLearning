import { describe, expect, it } from 'vitest'
import { classifyTone, medianF0, pitchTrack, scoreTones, segment, shape, yin } from './pitch'
import { alignSyllables, textToSyllables } from './asr'

const SR = 16000

/** Synthetic voiced syllable: harmonic-rich tone gliding through f0(t) (t in 0..1). */
function glide(f0: (t: number) => number, sec = 0.4, phase = { p: 0 }): Float32Array {
  const n = Math.round(sec * SR)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    phase.p += (2 * Math.PI * f0(i / n)) / SR
    out[i] = 0.5 * Math.sin(phase.p) + 0.25 * Math.sin(2 * phase.p) + 0.12 * Math.sin(3 * phase.p)
  }
  return out
}

const silence = (sec: number) => new Float32Array(Math.round(sec * SR))
const concat = (...parts: Float32Array[]) => {
  const out = new Float32Array(parts.reduce((a, p) => a + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

const TONES: Record<number, (t: number) => number> = {
  1: () => 260,
  2: (t) => 190 + 90 * t,
  3: (t) => 190 - 50 * Math.sin(Math.PI * Math.min(1, t * 1.2)),
  4: (t) => 290 - 130 * t,
}

describe('yin', () => {
  it('finds the fundamental of a harmonic tone', () => {
    for (const f of [110, 200, 320]) {
      const est = yin(glide(() => f, 0.04), SR)
      expect(Math.abs(est - f) / f).toBeLessThan(0.03)
    }
  })
  it('returns 0 for silence', () => {
    expect(yin(silence(0.04), SR)).toBe(0)
  })
})

describe('pitch track + tone classification', () => {
  it('tracks a steady tone', () => {
    const tr = pitchTrack(concat(silence(0.1), glide(() => 220), silence(0.1)), SR)
    expect(Math.abs(medianF0(tr) - 220)).toBeLessThan(8)
  })

  it('classifies synthetic contours for tones 1-4 in a 4-syllable utterance', () => {
    const phase = { p: 0 }
    const audio = concat(...[1, 2, 3, 4].flatMap((t) => [glide(TONES[t], 0.35, phase), silence(0.08)]))
    const tr = pitchTrack(audio, SR)
    const ref = medianF0(tr)
    const segs = segment(tr, 4)
    const guesses = segs.map((s) => classifyTone(shape(s, ref)))
    expect(guesses).toEqual([1, 2, 3, 4])
  })

  it('scores a matching utterance higher than a wrong-tone one', () => {
    const say = (tones: number[]) => {
      const phase = { p: 0 }
      return pitchTrack(concat(...tones.flatMap((t) => [glide(TONES[t], 0.35, phase), silence(0.08)])), SR)
    }
    const target = [2, 4]
    const good = scoreTones(say(target), say(target), target)
    const bad = scoreTones(say(target), say([4, 2]), target)
    expect(good.overall).toBeGreaterThan(bad.overall)
    expect(good.perSyllable.every((s) => s.ok !== false)).toBe(true)
    expect(bad.perSyllable.some((s) => s.ok === false)).toBe(true)
  })
})

describe('recognition matching', () => {
  it('converts characters to tone-numbered pinyin', () => {
    expect(textToSyllables('你好，妈妈')).toEqual(['ni3', 'hao3', 'ma1', 'ma5'])
  })
  it('aligns a recognition with a missing syllable', () => {
    const r = alignSyllables(['wo3', 'ai4', 'ni3'], ['wo3', 'ni3'])
    expect(r).toHaveLength(3)
    expect(r[0].toneOk && r[0].initialOk && r[0].finalOk).toBe(true)
    expect(r[1].initialOk && r[1].finalOk).toBe(false)
    expect(r[2].toneOk && r[2].finalOk).toBe(true)
  })
})
