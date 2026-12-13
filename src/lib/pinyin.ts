// Pinyin utilities. Internal format: lowercase syllable + tone digit (1-5, 5 = neutral), ü written as "v".

const MARKS: Record<string, string> = {
  a: 'āáǎà',
  e: 'ēéěè',
  i: 'īíǐì',
  o: 'ōóǒò',
  u: 'ūúǔù',
  v: 'ǖǘǚǜ',
}

const MARK_TO_BASE: Record<string, [string, number]> = {}
for (const [base, marks] of Object.entries(MARKS)) {
  ;[...marks].forEach((m, i) => (MARK_TO_BASE[m] = [base, i + 1]))
}
MARK_TO_BASE['ü'] = ['v', 0]

export const INITIALS = ['zh', 'ch', 'sh', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'j', 'q', 'x', 'r', 'z', 'c', 's', 'y', 'w']

export const SYLLABLES = `a ai an ang ao
ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu
pa pai pan pang pao pei pen peng pi pian piao pie pin ping po pou pu
ma mai man mang mao me mei men meng mi mian miao mie min ming miu mo mou mu
fa fan fang fei fen feng fo fou fu
da dai dan dang dao de dei den deng di dia dian diao die ding diu dong dou du duan dui dun duo
ta tai tan tang tao te teng ti tian tiao tie ting tong tou tu tuan tui tun tuo
na nai nan nang nao ne nei nen neng ni nian niang niao nie nin ning niu nong nou nu nuan nun nuo nv nve
la lai lan lang lao le lei leng li lia lian liang liao lie lin ling liu lo long lou lu luan lun luo lv lve
ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan guang gui gun guo
ka kai kan kang kao ke kei ken keng kong kou ku kua kuai kuan kuang kui kun kuo
ha hai han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo
ji jia jian jiang jiao jie jin jing jiong jiu ju juan jue jun
qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun
xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun
zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang zhui zhun zhuo
cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo
sha shai shan shang shao she shei shen sheng shi shou shu shua shuai shuan shuang shui shun shuo
ran rang rao re ren reng ri rong rou ru rua ruan rui run ruo
za zai zan zang zao ze zei zen zeng zi zong zou zu zuan zui zun zuo
ca cai can cang cao ce cen ceng ci cong cou cu cuan cui cun cuo
sa sai san sang sao se sen seng si song sou su suan sui sun suo
ya yan yang yao ye yi yin ying yo yong you yu yuan yue yun
wa wai wan wang wei wen weng wo wu
e ei en eng er o ou`.split(/\s+/)

const SYLLABLE_SET = new Set(SYLLABLES)

export interface Syl {
  base: string // without tone, ü as v
  tone: number // 1-5
}

export function parseSyl(s: string): Syl {
  const m = /^([a-zü:]+)([1-5])?$/.exec(s.toLowerCase().replace('ü', 'v').replace('u:', 'v'))
  if (!m) return { base: s.toLowerCase(), tone: 5 }
  return { base: m[1].replace('ü', 'v'), tone: m[2] ? Number(m[2]) : 5 }
}

export function toneOf(s: string): number {
  return parseSyl(s).tone
}

/** Split a toneless syllable into initial and final (y/w count as initials). */
export function splitInitial(base: string): { initial: string; final: string } {
  for (const i of INITIALS) if (base.startsWith(i) && base.length > i.length) return { initial: i, final: base.slice(i.length) }
  return { initial: '', final: base }
}

/** "nv3" -> "nǚ", "jv3" -> "jǔ". */
export function numToMark(syl: string): string {
  const { base, tone } = parseSyl(syl)
  let b = base
  // after j q x y, ü is written u
  if (/^[jqxy]v/.test(b)) b = b.replace('v', 'u')
  const display = (s: string) => s.replace('v', 'ü')
  if (tone === 5 || tone < 1) return display(b)
  let idx = b.search(/[ae]/)
  if (idx < 0) idx = b.indexOf('ou')
  if (idx < 0) {
    for (let i = b.length - 1; i >= 0; i--) if ('iouv'.includes(b[i])) { idx = i; break }
  }
  if (idx < 0) return display(b)
  const ch = b[idx]
  return display(b.slice(0, idx)) + MARKS[ch][tone - 1] + display(b.slice(idx + 1))
}

export function pinyinToMarks(pinyin: string): string {
  return pinyin.split(' ').filter(Boolean).map(numToMark).join(' ')
}

/** "nǚ" -> "nv3"; plain "ma" -> "ma5". */
export function markToNum(s: string): string {
  let tone = 5
  let out = ''
  for (const ch of s.toLowerCase()) {
    const hit = MARK_TO_BASE[ch]
    if (hit) {
      out += hit[0]
      if (hit[1]) tone = hit[1]
    } else out += ch
  }
  return out + tone
}

/** Normalise j/q/x/y + ü to the written u form so "jv3" and "ju3" compare equal. */
export function canonical(syl: string): string {
  const { base, tone } = parseSyl(syl)
  return base.replace(/^([jqxy])v/, '$1u') + tone
}

export function isValidSyllable(base: string): boolean {
  return SYLLABLE_SET.has(base.replace(/^([jqxy])v/, '$1u'))
}

function splitToneless(word: string): string[] | null {
  // Greedy longest-match segmentation using known syllables (with backtracking).
  if (!word) return []
  for (let len = Math.min(6, word.length); len >= 1; len--) {
    const head = word.slice(0, len)
    if (isValidSyllable(head)) {
      const rest = splitToneless(word.slice(len))
      if (rest) return [head, ...rest]
    }
  }
  return null
}

/**
 * Parse free learner input into numbered syllables.
 * Accepts "ni3 hao3", "ni3hao3", "nǐ hǎo", "nǐhǎo", "lv4", "lü4", "lu:4". Syllables without a tone get 5.
 */
export function parseInput(input: string): string[] {
  const text = input.toLowerCase().replace(/u:/g, 'v').replace(/[’'`,.;!?，。？！-]/g, ' ').trim()
  if (!text) return []
  const out: string[] = []
  for (const token of text.split(/\s+/)) {
    if (/\d/.test(token)) {
      for (const m of token.matchAll(/([a-zü]+)([0-5])?/g)) out.push(markToNum(m[1]).slice(0, -1) + (m[2] && m[2] !== '0' ? m[2] : '5'))
      continue
    }
    // Tone marks: strip marks, segment, then re-attach the tone to the syllable containing the mark
    const chars = [...token]
    const plain = chars.map((c) => (MARK_TO_BASE[c] ? MARK_TO_BASE[c][0] : c)).join('')
    const parts = splitToneless(plain) ?? [plain]
    let pos = 0
    for (const p of parts) {
      const seg = chars.slice(pos, pos + p.length).join('')
      pos += p.length
      out.push(markToNum(seg))
    }
  }
  return out.map(canonical)
}

export interface SylResult {
  target: string
  given?: string
  initialOk: boolean
  finalOk: boolean
  toneOk: boolean
}

/** Position-wise comparison of target vs given syllables. */
export function compareSyllables(target: string[], given: string[]): SylResult[] {
  return target.map((t, i) => {
    const g = given[i]
    if (!g) return { target: t, initialOk: false, finalOk: false, toneOk: false }
    const a = parseSyl(canonical(t))
    const b = parseSyl(canonical(g))
    const sa = splitInitial(a.base)
    const sb = splitInitial(b.base)
    return { target: t, given: g, initialOk: sa.initial === sb.initial, finalOk: sa.final === sb.final, toneOk: a.tone === b.tone }
  })
}

export function isCorrect(results: SylResult[], given: string[]): boolean {
  return results.length === given.length && results.every((r) => r.initialOk && r.finalOk && r.toneOk)
}

/**
 * Surface tones after tone sandhi: 3-3 -> 2-3, 不 bu4 before tone 4 -> bu2, 一 yi1 before 4 -> yi2, before 1/2/3 -> yi4.
 * hanzi (optional) lets us detect 不/一 precisely; without it, "bu4"/"yi1" are treated as 不/一.
 */
export function applySandhi(syllables: string[], hanzi?: string): string[] {
  const PUNCT = /[，。？！、,.?!\s：:；;“”"'…—-]/
  const chars: string[] = []
  const pauseAfter = new Set<number>() // sandhi doesn't cross a punctuation pause
  for (const c of hanzi ?? '') {
    if (PUNCT.test(c)) { if (chars.length) pauseAfter.add(chars.length - 1) }
    else chars.push(c)
  }
  const parsed = syllables.map(parseSyl)
  const out = parsed.map((p) => ({ ...p }))
  for (let i = 0; i < parsed.length - 1; i++) {
    if (pauseAfter.has(i)) continue
    const next = parsed[i + 1].tone
    const ch = chars[i]
    const isBu = ch ? ch === '不' : parsed[i].base === 'bu' && parsed[i].tone === 4
    const isYi = ch ? ch === '一' : parsed[i].base === 'yi' && parsed[i].tone === 1
    if (isBu && parsed[i].tone === 4 && next === 4) out[i].tone = 2
    else if (isYi && parsed[i].tone === 1 && next !== 5) out[i].tone = next === 4 ? 2 : 4
  }
  // 3-3 sandhi, applied right-to-left on the original tones so 3-3-3 -> 2-2-3
  for (let i = parsed.length - 2; i >= 0; i--) {
    if (!pauseAfter.has(i) && parsed[i].tone === 3 && parsed[i + 1].tone === 3) out[i].tone = 2
  }
  return out.map((p) => p.base + p.tone)
}

export const TONE_NAMES = ['', 'high flat', 'rising', 'dip', 'falling', 'neutral']
