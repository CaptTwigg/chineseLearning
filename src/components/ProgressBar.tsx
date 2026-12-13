/** Progress bar; value 0..1. Uses transform scaling (no layout animation). */
export function ProgressBar({ value, label }: { value: number; label?: string }) {
  const v = Math.max(0, Math.min(1, value))
  return (
    <div className="progress-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)}>
      <div style={{ transform: `scaleX(${v})` }} />
    </div>
  )
}
