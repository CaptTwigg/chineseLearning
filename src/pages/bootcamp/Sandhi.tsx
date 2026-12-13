import { useRef, useState } from 'react'
import { PinyinText } from '../../components/PinyinText'
import { PlayButton } from '../../components/PlayButton'
import { ITEMS } from '../../data/topics'
import { playItem } from '../../lib/audio'
import { applySandhi, numToMark, parseSyl } from '../../lib/pinyin'
import type { Item } from '../../types'
import { creditSince, useAutoplay } from './shared'

const QUIZ_N = 10
const PUNCT = /[\s，。？！、,.?!：:；;“”"'…—-]/g

const syllablesOf = (it: Item) => it.pinyin.split(' ').filter(Boolean)
const charsOf = (it: Item) => [...it.hanzi.replace(PUNCT, '')]
const toneOf = (s: string) => parseSyl(s).tone
/** Tone of the syllable after index i, or 0 if there is none. */
const nextTone = (s: string[], i: number) => (i + 1 < s.length ? toneOf(s[i + 1]) : 0)

/** Indexes of syllables whose spoken tone differs from the written tone. */
function changedIdx(it: Item): number[] {
  const syls = syllablesOf(it)
  const surface = applySandhi(syls, it.hanzi)
  return syls.flatMap((s, i) => (toneOf(surface[i]) !== toneOf(s) ? [i] : []))
}

const RULES = [
  {
    title: 'Third tone + third tone',
    rule: 'When two third tones meet, the first one is spoken as a second tone (rising). The written tones stay the same.',
    match: (it: Item) => {
      const s = syllablesOf(it)
      return s.some((x, i) => toneOf(x) === 3 && nextTone(s, i) === 3)
    },
  },
  {
    title: 'bù (“not”)',
    rule: 'bù is spoken bú when the next syllable has a fourth tone.',
    match: (it: Item) => {
      const s = syllablesOf(it)
      const c = charsOf(it)
      return s.some((_, i) => c[i] === '不' && nextTone(s, i) === 4)
    },
  },
  {
    title: 'yī (“one”)',
    rule: 'yī is spoken yí before a fourth tone, and yì before a first, second or third tone.',
    match: (it: Item) => {
      const s = syllablesOf(it)
      const c = charsOf(it)
      return s.some((_, i) => c[i] === '一' && nextTone(s, i) > 0 && nextTone(s, i) !== 5)
    },
  },
]

const EXAMPLES = RULES.map((r) => ITEMS.filter(r.match).slice(0, 3))

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

function buildQuiz(): Item[] {
  const changing = shuffle(ITEMS.filter((it) => changedIdx(it).length === 1))
  const plain = shuffle(ITEMS.filter((it) => changedIdx(it).length === 0 && syllablesOf(it).length >= 2))
  const take = changing.slice(0, 6)
  return shuffle([...take, ...plain.slice(0, QUIZ_N - take.length)])
}

function SandhiQuiz() {
  const [quiz, setQuiz] = useState<Item[] | null>(null)
  const [i, setI] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [score, setScore] = useState(0)
  const t0 = useRef(0)

  const item = quiz?.[i]
  const replay = useAutoplay(item ?? null, (it) => playItem(it))
  const syls = item ? syllablesOf(item) : []
  const changed = item ? changedIdx(item) : []
  const correct = changed.length ? changed[0] : -1

  const start = () => {
    const q = buildQuiz()
    t0.current = Date.now()
    setQuiz(q)
    setI(0)
    setPicked(null)
    setScore(0)
  }
  const choose = (k: number) => {
    if (!item || picked !== null) return
    setPicked(k)
    if (k === correct) setScore((s) => s + 1)
    creditSince(t0.current)
  }
  const next = () => {
    t0.current = Date.now()
    setPicked(null)
    setI((x) => x + 1)
  }

  if (!quiz) {
    return (
      <section className="card stack center">
        <h3>Quiz</h3>
        <p>{QUIZ_N} recordings. Listen, then pick the syllable whose tone changes when spoken, or “None”.</p>
        <button type="button" className="btn btn-primary btn-block" onClick={start}>
          Start quiz
        </button>
      </section>
    )
  }

  if (!item) {
    return (
      <section className="card stack center">
        <h3>Quiz done</h3>
        <p className="big">
          {score} / {quiz.length}
        </p>
        <button type="button" className="btn btn-primary btn-block" onClick={start}>
          Again
        </button>
      </section>
    )
  }

  const stateOf = (k: number) => (picked === null ? '' : k === correct ? 'correct' : k === picked ? 'wrong' : '')

  return (
    <section className="card stack">
      <p className="small muted">
        Question {i + 1} of {quiz.length} · score {score}
      </p>
      <div className="center">
        <PlayButton size="lg" label="Replay" onPlay={replay} />
      </div>
      <p className="small muted">
        Written: <PinyinText pinyin={item.pinyin} size="md" />
      </p>
      <p>Which syllable changes tone when spoken?</p>
      <div className="grid-2">
        {syls.map((s, k) => (
          <button key={k} type="button" className={`choice bc-choice tone-${toneOf(s)} ${stateOf(k)}`.trim()} onClick={() => choose(k)}>
            {numToMark(s)}
          </button>
        ))}
        <button type="button" className={`choice bc-choice ${stateOf(-1)}`.trim()} onClick={() => choose(-1)}>
          None
        </button>
      </div>
      {picked !== null && (
        <>
          <p className={`feedback ${picked === correct ? 'ok' : 'bad'}`}>
            {picked === correct ? 'Correct!' : 'Not quite.'} Spoken: <PinyinText pinyin={item.pinyin} hanzi={item.hanzi} sandhi size="lg" />
          </p>
          <button type="button" className="btn btn-primary btn-block" autoFocus onClick={next}>
            Next
          </button>
        </>
      )}
    </section>
  )
}

export default function Sandhi() {
  return (
    <>
      <section className="card stack">
        <h2>Tone sandhi</h2>
        <p className="small muted">
          Written tones are not always what you say. Sandhi changes the spoken tone while the written form stays the same. Listen to the spoken version.
        </p>
      </section>
      {RULES.map((r, ri) => (
        <section className="card stack" key={r.title}>
          <h3>{r.title}</h3>
          <p>{r.rule}</p>
          {EXAMPLES[ri].map((it) => (
            <div className="row" key={it.id}>
              <div className="stack" style={{ flex: 1 }}>
                <span className="small muted">Written</span>
                <PinyinText pinyin={it.pinyin} size="md" />
                <span className="small muted">Spoken</span>
                <PinyinText pinyin={it.pinyin} hanzi={it.hanzi} sandhi size="md" />
                <span className="small muted">{it.en}</span>
              </div>
              <PlayButton label="Play" onPlay={() => playItem(it).catch(() => {})} />
            </div>
          ))}
        </section>
      ))}
      <SandhiQuiz />
    </>
  )
}
