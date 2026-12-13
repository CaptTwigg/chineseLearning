import { contour, type PitchFrame } from '../lib/pitch'

interface Props {
  reference?: PitchFrame[] | null
  you?: PitchFrame[] | null
  height?: number
}

const RANGE = 9 // semitones above/below speaker median shown

function path(track: PitchFrame[], w: number, h: number): string {
  const c = contour(track)
  if (c.length < 2) return ''
  const t0 = c[0].t
  const t1 = c[c.length - 1].t || t0 + 1
  let d = ''
  let prevT = -1
  for (const p of c) {
    const x = ((p.t - t0) / (t1 - t0)) * w
    const y = h / 2 - (Math.max(-RANGE, Math.min(RANGE, p.st)) / RANGE) * (h / 2 - 4)
    // break the line across gaps (unvoiced consonants / pauses)
    d += `${prevT >= 0 && p.t - prevT < 0.05 ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)} `
    prevT = p.t
  }
  return d
}

/** Pitch contours (speaker-normalised, time-normalised): reference in grey, learner in accent colour. */
export function ContourChart({ reference, you, height = 140 }: Props) {
  const w = 320
  const h = height
  return (
    <figure style={{ margin: '0.5rem 0' }}>
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} role="img" aria-label="Pitch contour: reference versus your voice" style={{ background: 'var(--surface-2, rgba(0,0,0,0.03))', borderRadius: 8 }}>
        <line x1="0" x2={w} y1={h / 2} y2={h / 2} stroke="currentColor" strokeOpacity="0.12" strokeDasharray="4 4" />
        {reference ? <path d={path(reference, w, h)} fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /> : null}
        {you ? <path d={path(you, w, h)} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /> : null}
      </svg>
      <figcaption className="small muted row" style={{ gap: '1rem' }}>
        <span><span style={{ opacity: 0.45 }}>▬</span> native speaker</span>
        <span><span style={{ color: 'var(--accent)' }}>▬</span> you</span>
        <span className="spacer" />
        <span>high ↑ low ↓</span>
      </figcaption>
    </figure>
  )
}
