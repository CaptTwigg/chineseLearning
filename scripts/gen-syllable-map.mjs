// Builds scripts/syllable-chars.json: one common, non-polyphonic hanzi per pinyin syllable+tone (1-4),
// used only to make edge-tts pronounce isolated syllables. Prefers GB2312 level-1 (most common) characters.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pinyin, polyphonic } from 'pinyin-pro'

const dec = new TextDecoder('gbk')
const common = []
for (let hi = 0xb0; hi <= 0xd7; hi++)
  for (let lo = 0xa1; lo <= 0xfe; lo++) {
    const ch = dec.decode(new Uint8Array([hi, lo]))
    if (/^\p{Script=Han}$/u.test(ch)) common.push(ch)
  }
const level2 = []
for (let hi = 0xd8; hi <= 0xf7; hi++)
  for (let lo = 0xa1; lo <= 0xfe; lo++) {
    const ch = dec.decode(new Uint8Array([hi, lo]))
    if (/^\p{Script=Han}$/u.test(ch)) level2.push(ch)
  }

const map = {}
for (const pass of [common, level2]) {
  for (const ch of pass) {
    const readings = polyphonic(ch, { toneType: 'num', type: 'array' })[0] ?? []
    if (readings.length !== 1) continue
    const syl = pinyin(ch, { toneType: 'num' }).replace('ü', 'v')
    if (!/^[a-z]+[1-4]$/.test(syl)) continue
    if (!map[syl]) map[syl] = ch
  }
}
writeFileSync(join(import.meta.dirname, 'syllable-chars.json'), JSON.stringify(map, null, 0))
console.log(`common=${common.length} level2=${level2.length} syllables=${Object.keys(map).length}`)
