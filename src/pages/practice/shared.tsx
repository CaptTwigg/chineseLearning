import { useCallback, useRef } from 'react'
import { PinyinText } from '../../components/PinyinText'
import { PlayButton } from '../../components/PlayButton'
import { playItem } from '../../lib/audio'
import { addPracticeSeconds } from '../../lib/db'
import { applySandhi, canonical, compareSyllables, numToMark, type SylResult } from '../../lib/pinyin'
import type { Item } from '../../types'

/** Track practice time: credit seconds since the last answer (capped so idle time doesn't count). */
export function useTimer() {
  const last = useRef(Date.now())
  return useCallback(() => {
    const now = Date.now()
    addPracticeSeconds(Math.min(60, Math.round((now - last.current) / 1000)))
    last.current = now
  }, [])
}

export function SandhiHint({ item }: { item: Item }) {
  const spoken = applySandhi(item.pinyin.split(' '), item.hanzi)
  if (spoken.join(' ') === item.pinyin) return null
  return (
    <p className="small muted">
      Spoken as <PinyinText pinyin={item.pinyin} hanzi={item.hanzi} sandhi size="sm" /> (tone change)
    </p>
  )
}

export function Players({ item }: { item: Item }) {
  return (
    <div className="row" style={{ justifyContent: 'center' }}>
      <PlayButton onPlay={() => playItem(item)} label="Play" size="lg" />
      <PlayButton onPlay={() => playItem(item, { slow: true })} label="Slow" />
    </div>
  )
}

/** A typed syllable is accepted if it matches the citation tone or the spoken (sandhi) tone. */
export function gradePinyin(item: Item, given: string[]): SylResult[] {
  const target = item.pinyin.split(' ')
  const spoken = applySandhi(target, item.hanzi)
  const a = compareSyllables(target, given)
  const b = compareSyllables(spoken, given)
  return a.map((r, i) => (r.toneOk || !b[i].toneOk ? r : { ...r, toneOk: true }))
}

export function SyllableFeedback({ res }: { res: SylResult[] }) {
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: '0.75rem', marginTop: '0.75rem' }} aria-label="Per-syllable feedback">
      {res.map((r, i) => {
        const ok = r.initialOk && r.finalOk && r.toneOk
        return (
          <div key={i} className="center small" style={{ minWidth: '3.5rem' }}>
            <div className={ok ? 'ok' : 'bad'} style={{ fontSize: '1.2rem' }}>{r.given ? numToMark(canonical(r.given)) : '—'}</div>
            {ok ? (
              <div className="ok">✓</div>
            ) : (
              <div className="muted">
                {[!r.initialOk && 'initial', !r.finalOk && 'final', !r.toneOk && 'tone'].filter(Boolean).join(' · ')}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

