import { useMemo } from 'react'
import { PlayButton } from '../../components/PlayButton'
import { playSyllable } from '../../lib/audio'
import { numToMark, TONE_NAMES } from '../../lib/pinyin'
import { ToneContour, useAvailable, withTones } from './shared'

const INFO: Record<number, string> = {
  1: 'High and level, held steady, like a singer holding one note.',
  2: 'Starts mid and rises, like the lift in a surprised “huh?”.',
  3: 'Starts mid, dips low, then rises. Said alone it sounds like a long low dip.',
  4: 'Drops sharply from high to low, like a firm “No!”.',
  5: 'Short and light with no fixed pitch, like the unstressed ending of “mama”.',
}

const EXAMPLE_BASES = ['ma', 'ba', 'yi']

function exampleFor(avail: Set<string>, tone: number): string | undefined {
  return EXAMPLE_BASES.map((b) => `${b}${tone}`).find((s) => avail.has(s)) ?? withTones(avail, [tone])[0]
}

export default function TonesLearn() {
  const avail = useAvailable()
  const examples = useMemo(() => (avail ? [1, 2, 3, 4, 5].map((t) => exampleFor(avail, t)) : []), [avail])

  return (
    <>
      <section className="card stack">
        <p>Mandarin has four tones plus a light neutral tone. The tone changes the meaning, so listen for the shape of the pitch.</p>
        <p className="small muted">Tip: In real speech tone 3 is mostly a low dip — the full dip-and-rise only appears at the end.</p>
      </section>
      <div className="stack">
        {[1, 2, 3, 4, 5].map((t, i) => {
          const syl = examples[i]
          return (
            <section className="card row" key={t}>
              <ToneContour tone={t} />
              <div className="stack" style={{ flex: 1 }}>
                <h2 className={`tone-${t}`}>
                  {t}. {TONE_NAMES[t]}
                </h2>
                <p>{INFO[t]}</p>
              </div>
              {syl && <PlayButton label={numToMark(syl)} onPlay={() => playSyllable(syl).catch(() => {})} />}
            </section>
          )
        })}
      </div>
    </>
  )
}
