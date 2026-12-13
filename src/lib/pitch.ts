/** Pitch tracking and tone comparison (pure functions, no DOM). */

export interface PitchFrame {
  t: number // seconds
  f0: number // Hz, 0 = unvoiced
  rms: number
}

/** YIN fundamental-frequency estimate for one frame; 0 if unvoiced. */
export function yin(frame: Float32Array, sr: number, fmin = 70, fmax = 500, threshold = 0.15, fallback = 0.35): number {
  const maxLag = Math.min(Math.floor(sr / fmin), Math.floor(frame.length / 2))
  const minLag = Math.max(2, Math.floor(sr / fmax))
  const w = frame.length - maxLag
  const d = new Float32Array(maxLag + 1)
  for (let tau = 1; tau <= maxLag; tau++) {
    let s = 0
    for (let i = 0; i < w; i++) {
      const diff = frame[i] - frame[i + tau]
      s += diff * diff
    }
    d[tau] = s
  }
  // cumulative mean normalised difference
  let running = 0
  const cmnd = new Float32Array(maxLag + 1)
  cmnd[0] = 1
  for (let tau = 1; tau <= maxLag; tau++) {
    running += d[tau]
    cmnd[tau] = running > 0 ? (d[tau] * tau) / running : 1
  }
  let tau = -1
  let best = -1
  for (let t = minLag; t <= maxLag; t++) {
    if (cmnd[t] < threshold) {
      while (t + 1 <= maxLag && cmnd[t + 1] < cmnd[t]) t++
      tau = t
      break
    }
    if (best < 0 || cmnd[t] < cmnd[best]) best = t
  }
  // Breathy/creaky voices rarely dip below the threshold; accept a clear global minimum instead.
  if (tau < 0 && best > 0 && cmnd[best] < fallback) tau = best
  if (tau < 0) return 0
  // parabolic interpolation
  const a = cmnd[tau - 1] ?? cmnd[tau]
  const b = cmnd[tau]
  const c = cmnd[tau + 1] ?? cmnd[tau]
  const denom = a + c - 2 * b
  const shift = denom !== 0 ? (a - c) / (2 * denom) : 0
  return sr / (tau + shift)
}

/** Pitch track with 10 ms hop and 40 ms window. Frames below the energy gate are unvoiced. */
export function pitchTrack(samples: Float32Array, sr: number, hopSec = 0.01, winSec = 0.04): PitchFrame[] {
  const hop = Math.round(sr * hopSec)
  const win = Math.round(sr * winSec)
  const frames: PitchFrame[] = []
  let peak = 0
  const rmsAll: number[] = []
  for (let start = 0; start + win <= samples.length; start += hop) {
    let s = 0
    for (let i = start; i < start + win; i++) s += samples[i] * samples[i]
    const rms = Math.sqrt(s / win)
    rmsAll.push(rms)
    if (rms > peak) peak = rms
  }
  const gate = Math.max(0.01, peak * 0.12)
  let k = 0
  for (let start = 0; start + win <= samples.length; start += hop, k++) {
    const rms = rmsAll[k]
    const f0 = rms >= gate ? yin(samples.subarray(start, start + win), sr) : 0
    frames.push({ t: start / sr, f0, rms })
  }
  return cleanTrack(frames)
}

/** Remove octave jumps and single-frame blips; drop isolated voiced frames. */
function cleanTrack(frames: PitchFrame[]): PitchFrame[] {
  const out = frames.map((f) => ({ ...f }))
  for (let i = 1; i < out.length - 1; i++) {
    const p = out[i - 1].f0
    const n = out[i + 1].f0
    const c = out[i].f0
    if (!c) continue
    if (!p && !n) out[i].f0 = 0
    else if (p && n) {
      const ref = (p + n) / 2
      if (c > ref * 1.7) out[i].f0 = c / 2
      else if (c < ref * 0.6) out[i].f0 = c * 2
    }
  }
  // drop octave errors (common on creaky tails): implausible jumps from the last trusted frame
  const voiced = out.map((f) => f.f0).filter(Boolean).sort((a, b) => a - b)
  const med = voiced.length ? voiced[Math.floor(voiced.length / 2)] : 0
  if (med) {
    let last = 0
    let lastT = -1
    for (const f of out) {
      if (!f.f0) continue
      const farFromMedian = Math.abs(hzToSemi(f.f0, med)) > 10
      const jump = last && f.t - lastT < 0.08 && Math.abs(hzToSemi(f.f0, last)) > 6
      if (farFromMedian || jump) f.f0 = 0
      else { last = f.f0; lastT = f.t }
    }
  }
  // median-of-5 smoothing over voiced frames
  const sm = out.map((f) => ({ ...f }))
  for (let i = 0; i < out.length; i++) {
    if (!out[i].f0) continue
    const win = out.slice(Math.max(0, i - 2), i + 3).map((f) => f.f0).filter(Boolean).sort((a, b) => a - b)
    sm[i].f0 = win[Math.floor(win.length / 2)]
  }
  return sm
}

export const hzToSemi = (hz: number, ref: number) => 12 * Math.log2(hz / ref)

/** Median voiced pitch (speaker reference). */
export function medianF0(track: PitchFrame[]): number {
  const v = track.map((f) => f.f0).filter(Boolean).sort((a, b) => a - b)
  return v.length ? v[Math.floor(v.length / 2)] : 0
}

/** Voiced contour in semitones relative to the speaker's median (speaker-normalised). */
export function contour(track: PitchFrame[]): { t: number; st: number }[] {
  const m = medianF0(track)
  if (!m) return []
  return track.filter((f) => f.f0).map((f) => ({ t: f.t, st: hzToSemi(f.f0, m) }))
}

/** Split the voiced part of a track into n syllable segments, using pauses/energy dips when possible. */
export function segment(track: PitchFrame[], n: number): PitchFrame[][] {
  const first = track.findIndex((f) => f.f0)
  let last = -1
  for (let i = track.length - 1; i >= 0; i--) if (track[i].f0) { last = i; break }
  if (first < 0 || n < 1) return []
  const span = track.slice(first, last + 1)
  if (n === 1) return [span.filter((f) => f.f0)]
  // candidate boundaries: unvoiced runs or local energy minima
  const cands: { i: number; score: number }[] = []
  for (let i = 2; i < span.length - 2; i++) {
    const unvoiced = !span[i].f0
    const dip = span[i].rms < span[i - 2].rms && span[i].rms < span[i + 2].rms
    if (unvoiced || dip) cands.push({ i, score: (unvoiced ? 1 : 0) + 1 - span[i].rms / (Math.max(span[i - 2].rms, span[i + 2].rms) || 1) })
  }
  // choose n-1 boundaries: prefer strong candidates near equal-length positions
  const bounds: number[] = []
  for (let k = 1; k < n; k++) {
    const ideal = (span.length * k) / n
    const tol = span.length / n / 2
    let best = Math.round(ideal)
    let bestScore = -Infinity
    for (const c of cands) {
      if (Math.abs(c.i - ideal) > tol) continue
      const s = c.score - Math.abs(c.i - ideal) / tol / 2
      if (s > bestScore) { bestScore = s; best = c.i }
    }
    bounds.push(best)
  }
  const segs: PitchFrame[][] = []
  let prev = 0
  for (const b of [...bounds, span.length]) {
    segs.push(span.slice(prev, Math.max(prev + 1, b)).filter((f) => f.f0))
    prev = b
  }
  return segs
}

/** Shape features of a syllable segment (semitones relative to the speaker median). */
export interface ToneShape {
  start: number
  end: number
  min: number
  minPos: number // 0..1
  mean: number
}

export function shape(seg: PitchFrame[], ref: number): ToneShape | null {
  if (seg.length < 3 || !ref) return null
  const st = seg.map((f) => hzToSemi(f.f0, ref))
  const k = Math.max(1, Math.floor(st.length / 5))
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
  let min = Infinity
  let minI = 0
  st.forEach((v, i) => { if (v < min) { min = v; minI = i } })
  return { start: avg(st.slice(0, k)), end: avg(st.slice(-k)), min, minPos: minI / (st.length - 1), mean: avg(st) }
}

/**
 * Heuristic tone classification from a contour shape (speaker-normalised semitones).
 * Returns 1-4, or 0 if unsure. Meant as a hint, not a verdict.
 */
export function classifyTone(s: ToneShape | null): number {
  if (!s) return 0
  const delta = s.end - s.start
  const dip = Math.min(s.start, s.end) - s.min
  if (delta <= -3) return 4
  if (dip >= 1.5 && s.minPos > 0.2 && s.minPos < 0.85) return 3
  if (s.mean < -1.5 && Math.abs(delta) < 3) return 3 // low tone 3 (half-third)
  if (delta >= 2) return 2
  if (Math.abs(delta) < 2 && s.mean >= -1) return 1
  return 0
}

/** Shape distance between two syllable contours (semitones; lower is more similar). */
export function shapeDistance(a: ToneShape, b: ToneShape): number {
  const da = a.end - a.start
  const db = b.end - b.start
  return Math.abs(da - db) * 0.6 + Math.abs(a.mean - b.mean) * 0.4 + Math.abs((Math.min(a.start, a.end) - a.min) - (Math.min(b.start, b.end) - b.min)) * 0.5
}

/** Dynamic time warping distance between two semitone sequences (mean absolute difference along path). */
export function dtw(a: number[], b: number[]): number {
  if (!a.length || !b.length) return Infinity
  const n = a.length
  const m = b.length
  const INF = 1e18
  let prev = new Float64Array(m + 1).fill(INF)
  let cur = new Float64Array(m + 1).fill(INF)
  const prevLen = new Float64Array(m + 1)
  const curLen = new Float64Array(m + 1)
  prev[0] = 0
  for (let i = 1; i <= n; i++) {
    cur.fill(INF)
    cur[0] = INF
    for (let j = 1; j <= m; j++) {
      const cost = Math.abs(a[i - 1] - b[j - 1])
      let best = prev[j - 1]
      let len = prevLen[j - 1]
      if (prev[j] < best) { best = prev[j]; len = prevLen[j] }
      if (cur[j - 1] < best) { best = cur[j - 1]; len = curLen[j - 1] }
      cur[j] = cost + best
      curLen[j] = len + 1
    }
    ;[prev, cur] = [cur, prev]
    prevLen.set(curLen)
  }
  return prev[m] / (prevLen[m] || 1)
}

/** Resample to a fixed length (for DTW speed and display). */
export function resample(v: number[], n: number): number[] {
  if (v.length <= 1) return v.slice()
  return Array.from({ length: n }, (_, i) => {
    const x = (i * (v.length - 1)) / (n - 1)
    const lo = Math.floor(x)
    const hi = Math.min(v.length - 1, lo + 1)
    return v[lo] + (v[hi] - v[lo]) * (x - lo)
  })
}

export interface ToneScore {
  overall: number // 0-100
  perSyllable: { ok: boolean | null; guess: number }[]
}

/** Compare learner vs reference pitch tracks for an utterance with n syllables (expected spoken tones given). */
export function scoreTones(ref: PitchFrame[], you: PitchFrame[], tones: number[]): ToneScore {
  const n = tones.length
  const rc = contour(ref).map((p) => p.st)
  const yc = contour(you).map((p) => p.st)
  if (yc.length < 5) return { overall: 0, perSyllable: tones.map(() => ({ ok: null, guess: 0 })) }
  const d = dtw(resample(rc, 60), resample(yc, 60))
  const overall = Math.round(100 * Math.exp(-d / 3))
  const rm = medianF0(ref)
  const ym = medianF0(you)
  const rs = segment(ref, n)
  const ys = segment(you, n)
  const perSyllable = tones.map((tone, i) => {
    const a = shape(rs[i] ?? [], rm)
    const b = shape(ys[i] ?? [], ym)
    const guess = n === 1 ? classifyTone(b) : 0
    if (!b) return { ok: null, guess }
    if (tone === 5) return { ok: null, guess } // neutral tones are too short to judge
    if (!a) return { ok: guess ? guess === tone : null, guess }
    return { ok: shapeDistance(a, b) < 2.2, guess }
  })
  return { overall, perSyllable }
}
