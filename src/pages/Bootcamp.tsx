import { useState, type ComponentType } from 'react'
import { Link } from 'react-router-dom'
import InitialsFinals from './bootcamp/InitialsFinals'
import PairDrill from './bootcamp/PairDrill'
import Sandhi from './bootcamp/Sandhi'
import ToneDrill from './bootcamp/ToneDrill'
import TonesLearn from './bootcamp/TonesLearn'
import TypeDrill from './bootcamp/TypeDrill'

const SECTIONS: { id: string; label: string; View: ComponentType }[] = [
  { id: 'tones', label: 'Tones', View: TonesLearn },
  { id: 'tone-id', label: 'Tone ID', View: ToneDrill },
  { id: 'pairs', label: 'Tone pairs', View: PairDrill },
  { id: 'initials', label: 'Initials & finals', View: InitialsFinals },
  { id: 'sandhi', label: 'Sandhi', View: Sandhi },
  { id: 'type', label: 'Type it', View: TypeDrill },
]

export default function Bootcamp() {
  const [active, setActive] = useState(0)
  const Section = SECTIONS[active].View

  return (
    <>
      <div className="topbar">
        <h1>Pinyin bootcamp</h1>
      </div>
      <div className="tabs" role="tablist">
        {SECTIONS.map((s, i) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={i === active}
            className={i === active ? 'active' : undefined}
            onClick={() => setActive(i)}
          >
            {s.label}
          </button>
        ))}
      </div>
      <Section />
      <p className="small muted center">
        Practise whole phrases in <Link to="/topics">Practice</Link>.
      </p>
    </>
  )
}

