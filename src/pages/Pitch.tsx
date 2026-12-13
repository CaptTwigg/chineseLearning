import { useEffect, useMemo, useRef, useState } from 'react'
import { ContourChart } from '../components/ContourChart'
import { PinyinText } from '../components/PinyinText'
import { ITEMS } from '../data/topics'
import { decodeToSamples, recordUtterance, type RecordHandle } from '../lib/asr'
import { playItem, playSyllable, stop, syllableUrl } from '../lib/audio'
import { addPracticeSeconds, load } from '../lib/db'
import { applySandhi, numToMark, parseSyl, TONE_NAMES } from '../lib/pinyin'
import { pitchTrack, scoreTones, type PitchFrame, type ToneScore } from '../lib/pitch'
import { MicButton } from './practice/SpeakExercise'
import { referenceTrack } from './practice/speech'
import { ToneContour, useAvailable } from './bootcamp/shared'
import type { Item } from '../types'

type Target = { kind: 'syl'; syl: string } | { kind: 'item'; item: Item }

const BASES = ['ma', 'ba', 'yi', 'wu', 'shi', 'tang', 'hao', 'mai', 'xie', 'qing', 'ni', 'jia']

function targetTones(t: Target): number[] {
  if (t.kind === 'syl') return [parseSyl(t.syl).tone]
  return applySandhi(t.item.pinyin.split(' '), t.item.hanzi).map((s) => parseSyl(s).tone)
}

async function targetRef(t: Target): Promise<PitchFrame[] | null> {
  if (t.kind === 'item') return referenceTrack(t.item)
  try {
    const voice = (await load('settings')).voice
    return pitchTrack(await decodeToSamples(syllableUrl(t.syl, voice)), 16000)
  } catch {
    return null
  }
}

const shortItems = ITEMS.filter((i) => !i.custom && i.pinyin.split(' ').length <= 4)

/** "Tone mirror": say a syllable or short phrase and see your melody over the native speaker's. */
export default function Pitch() {
  const avail = useAvailable()
  const [base, setBase] = useState('ma')
  const [target, setTarget] = useState<Target>({ kind: 'syl', syl: 'ma1' })
  const [ref, setRef] = useState<PitchFrame[] | null>(null)
  const [you, setYou] = useState<PitchFrame[] | null>(null)
  const [score, setScore] = useState<ToneScore | null>(null)
  const [state, setState] = useState<'idle' | 'recording' | 'analysing'>('idle')
  const [level, setLevel] = useState(0)
  const [err, setErr] = useState('')
  const handle = useRef<RecordHandle | null>(null)

  const bases = useMemo(() => (avail ? BASES.filter((b) => [1, 2, 3, 4].some((t) => avail.has(b + t))) : BASES), [avail])

  useEffect(() => {
    setYou(null)
    setScore(null)
    setErr('')
    setRef(null)
    let alive = true
    targetRef(target).then((r) => {
      if (alive) setRef(r)
    })
    return () => {
      alive = false
      stop()
    }
  }, [target])

  const play = () => (target.kind === 'syl' ? playSyllable(target.syl) : playItem(target.item)).catch(() => {})

  const record = async () => {
    setErr('')
    let rec: RecordHandle
    try {
      rec = await recordUtterance(6)
    } catch (e) {
      setErr((e as { name?: string }).name === 'NotAllowedError' ? 'Microphone permission was denied. Allow it in the browser’s site settings.' : 'Could not start the microphone.')
      return
    }
    handle.current = rec
    setState('recording')
    const meter = setInterval(() => setLevel(rec.level()), 60)
    const started = Date.now()
    try {
      const r = await rec.done
      setState('analysing')
      const track = pitchTrack(r.samples, 16000)
      if (track.filter((f) => f.f0 > 0).length < 5) {
        setErr('No voice detected. Try again a bit louder.')
        return
      }
      setYou(track)
      setScore(ref ? scoreTones(ref, track, targetTones(target)) : null)
      addPracticeSeconds(Math.min(30, (Date.now() - started) / 1000 + 3))
    } finally {
      clearInterval(meter)
      setLevel(0)
      handle.current = null
      setState('idle')
    }
  }

  const pickSyl = (b: string) => {
    setBase(b)
    setTarget({ kind: 'syl', syl: `${b}${target.kind === 'syl' ? parseSyl(target.syl).tone : 1}` })
  }
  const randomPhrase = () => setTarget({ kind: 'item', item: shortItems[Math.floor(Math.random() * shortItems.length)] })

  const tones = targetTones(target)
  return (
    <div>
      <div className="topbar">
        <h1>Tone mirror</h1>
      </div>
      <p className="muted small">Say it, then compare your voice’s melody with a native speaker’s. The shape matters, not how high or low your voice is.</p>

      <section className="card">
        <div className="row" style={{ flexWrap: 'wrap', gap: '0.4rem' }} role="group" aria-label="Syllable">
          {bases.map((b) => (
            <button key={b} className={`small${target.kind === 'syl' && base === b ? ' btn-primary' : ''}`} onClick={() => pickSyl(b)}>
              {b}
            </button>
          ))}
          <button className={`small${target.kind === 'item' ? ' btn-primary' : ''}`} onClick={randomPhrase}>
            🎲 phrase
          </button>
        </div>
        {target.kind === 'syl' ? (
          <div className="row" style={{ gap: '0.4rem', marginTop: '0.6rem' }} role="group" aria-label="Tone">
            {[1, 2, 3, 4].map((t) => {
              const s = `${base}${t}`
              const ok = !avail || avail.has(s)
              return (
                <button key={t} disabled={!ok} className={target.syl === s ? 'btn-primary' : ''} onClick={() => setTarget({ kind: 'syl', syl: s })} aria-label={`${numToMark(s)}, tone ${t}`} style={{ flex: 1 }}>
                  <ToneContour tone={t} width={36} />
                  <div>{numToMark(s)}</div>
                </button>
              )
            })}
          </div>
        ) : null}
      </section>

      <section className="card center">
        {target.kind === 'syl' ? (
          <PinyinText pinyin={target.syl} size="xl" />
        ) : (
          <>
            <PinyinText pinyin={target.item.pinyin} hanzi={target.item.hanzi} size="xl" sandhi />
            <p>{target.item.en}</p>
          </>
        )}
        <p className="small muted">{tones.map((t) => TONE_NAMES[t]).join(' · ')}</p>
        <div className="stack">
          <button className="btn-block" onClick={play}>
            ▶ Listen
          </button>
          <MicButton state={state} level={level} onStart={record} onStop={() => handle.current?.stop()} />
        </div>
        {err ? <p className="feedback bad">{err}</p> : null}
        <ContourChart reference={ref} you={you} />
        {score ? (
          <div>
            <p>
              Melody match: <strong>{score.overall}%</strong>
            </p>
            <div className="row" style={{ justifyContent: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              {score.perSyllable.map((s, i) => (
                <span key={i} className={s.ok === null ? 'muted' : s.ok ? 'ok' : 'bad'}>
                  {s.ok === null ? '·' : s.ok ? '✓' : '✗'} tone {tones[i]}
                  {s.ok === false && s.guess ? ` (sounded ${TONE_NAMES[s.guess]})` : ''}
                </span>
              ))}
            </div>
          </div>
        ) : null}
      </section>
    </div>
  )
}
