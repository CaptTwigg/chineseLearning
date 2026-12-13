import { useState } from 'react'

interface Props {
  onPlay: () => Promise<void> | void
  label?: string
  size?: 'md' | 'lg'
  autoFocus?: boolean
}

/** Big round play button; shows a pulsing state while audio plays. */
export function PlayButton({ onPlay, label = 'Play', size = 'md', autoFocus }: Props) {
  const [playing, setPlaying] = useState(false)
  return (
    <button
      type="button"
      className={`play-btn play-${size}${playing ? ' playing' : ''}`}
      aria-label={label}
      autoFocus={autoFocus}
      onClick={async () => {
        setPlaying(true)
        try {
          await onPlay()
        } finally {
          setPlaying(false)
        }
      }}
    >
      <span aria-hidden>{playing ? '🔊' : '▶'}</span>
      {size === 'md' && label !== 'Play' ? <span className="play-label">{label}</span> : null}
    </button>
  )
}
