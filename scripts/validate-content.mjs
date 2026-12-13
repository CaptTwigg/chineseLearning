// Validates src/data/content/*.json: schema + pinyin cross-check with pinyin-pro.
// Usage: node scripts/validate-content.mjs [topic...]
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pinyin } from 'pinyin-pro'

const dir = join(import.meta.dirname, '..', 'src', 'data', 'content')
const only = process.argv.slice(2)
const files = readdirSync(dir).filter((f) => f.endsWith('.json') && (!only.length || only.includes(f.replace('.json', ''))))
const SYL = /^[a-z]+[1-5]$/
let errors = 0
let flags = 0
const ids = new Set()

for (const f of files) {
  const data = JSON.parse(readFileSync(join(dir, f), 'utf8'))
  const topic = f.replace('.json', '')
  if (data.topic !== topic) { console.log(`ERR ${f}: topic field "${data.topic}" != filename`); errors++ }
  const counts = { word: 0, phrase: 0 }
  for (const it of data.items) {
    const where = `${f} ${it.id}`
    if (ids.has(it.id)) { console.log(`ERR ${where}: duplicate id`); errors++ }
    ids.add(it.id)
    if (!it.id?.startsWith(topic + '-')) { console.log(`ERR ${where}: id must start with "${topic}-"`); errors++ }
    if (!['word', 'phrase'].includes(it.kind)) { console.log(`ERR ${where}: bad kind`); errors++ } else counts[it.kind]++
    if (!it.hanzi || !it.en || !it.pinyin) { console.log(`ERR ${where}: missing field`); errors++; continue }
    const hz = [...it.hanzi.replace(/[，。？！、,.?!\s：:；;“”"'…—-]/g, '')]
    const syl = it.pinyin.split(' ')
    if (!syl.every((s) => SYL.test(s))) { console.log(`ERR ${where}: bad pinyin syllable format "${it.pinyin}"`); errors++ }
    if (hz.length !== syl.length) { console.log(`ERR ${where}: ${hz.length} hanzi vs ${syl.length} syllables "${it.hanzi}" / "${it.pinyin}"`); errors++; continue }
    const ref = pinyin(hz.join(''), { toneType: 'num', type: 'array', toneSandhi: false }).map((s) => s.replace('ü', 'v').replace(/0$/, '5'))
    const diff = syl.map((s, i) => (s === ref[i] ? null : `${hz[i]}:${s}≠${ref[i]}`)).filter(Boolean)
    if (diff.length) { console.log(`FLAG ${where} "${it.hanzi}" ${diff.join(', ')}`); flags++ }
  }
  console.log(`${f}: ${counts.word} words, ${counts.phrase} phrases`)
}
console.log(`\n${errors} errors, ${flags} flags (flags = disagreement with pinyin-pro; review manually)`)
process.exit(errors ? 1 : 0)
