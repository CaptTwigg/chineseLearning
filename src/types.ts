export type TopicId =
  | 'greetings'
  | 'family'
  | 'food'
  | 'feelings'
  | 'routine'
  | 'numbers'
  | 'intro'
  | 'health'
  | 'holidays'
  | 'mine'

export interface Item {
  id: string
  topic: TopicId
  kind: 'word' | 'phrase'
  /** Kept internally (TTS, ASR matching); never shown to the learner. */
  hanzi: string
  /** Citation tones, tone numbers, space separated, ü as v, 5 = neutral. e.g. "ni3 hao3" */
  pinyin: string
  en: string
  note?: string
  /** True for user-added "My phrases" (audio comes from browser TTS). */
  custom?: boolean
}

export type Skill = 'listen' | 'pinyin' | 'speak'

export type VoiceId = 'f' | 'm'

export interface Settings {
  voice: VoiceId
  dailyMinutes: number
  newPerDay: number
  showEnglish: boolean
  asrMode: 'local' | 'cloud'
  ai: { baseUrl: string; apiKey: string; model: string; dailyTokenCap: number }
  gist: { token: string; gistId: string; lastSync?: string }
}

export interface FamilyMember {
  name: string
  relation: string
  /** How the learner addresses them in Mandarin, pinyin with tone numbers, e.g. "a1 yi2" */
  address?: string
}

export interface Profile {
  myName: string
  partnerName: string
  members: FamilyMember[]
}

export interface ReviewLogEntry {
  t: string // ISO time
  itemId: string
  skill: Skill
  correct: boolean
  /** Per-tone accuracy tracking: tones of syllables answered, and which were right */
  tones?: { tone: number; ok: boolean }[]
}
