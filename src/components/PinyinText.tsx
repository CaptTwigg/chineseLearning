import { applySandhi, numToMark, parseSyl } from '../lib/pinyin'

interface Props {
  pinyin: string // tone-number pinyin, space separated
  hanzi?: string // only used for sandhi detection, never rendered
  sandhi?: boolean // show spoken (sandhi) tones instead of citation tones
  size?: 'sm' | 'md' | 'lg' | 'xl'
  marks?: boolean // false = show tone numbers instead of marks
}

/** Renders pinyin with per-tone colours (1 red, 2 orange, 3 green, 4 blue, neutral grey). */
export function PinyinText({ pinyin, hanzi, sandhi, size = 'md', marks = true }: Props) {
  const syls = pinyin.split(' ').filter(Boolean)
  const shown = sandhi ? applySandhi(syls, hanzi) : syls
  return (
    <span className={`pinyin pinyin-${size}`}>
      {shown.map((s, i) => {
        const { tone } = parseSyl(s)
        const changed = sandhi && s !== syls[i]
        return (
          <span key={i} className={`tone-${tone}${changed ? ' sandhi' : ''}`} title={changed ? `written ${numToMark(syls[i])}` : undefined}>
            {marks ? numToMark(s) : s}
          </span>
        )
      })}
    </span>
  )
}
