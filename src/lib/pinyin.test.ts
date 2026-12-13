import { describe, expect, it } from 'vitest'
import { applySandhi, compareSyllables, isCorrect, markToNum, numToMark, parseInput, pinyinToMarks } from './pinyin'

describe('numToMark', () => {
  it('places marks by the standard rules', () => {
    expect(pinyinToMarks('ni3 hao3')).toBe('nǐ hǎo')
    expect(numToMark('xie4')).toBe('xiè')
    expect(numToMark('gou3')).toBe('gǒu')
    expect(numToMark('gui4')).toBe('guì')
    expect(numToMark('liu2')).toBe('liú')
    expect(numToMark('ma5')).toBe('ma')
  })
  it('handles ü', () => {
    expect(numToMark('nv3')).toBe('nǚ')
    expect(numToMark('lve4')).toBe('lüè')
    expect(numToMark('qu4')).toBe('qù')
    expect(numToMark('jv3')).toBe('jǔ')
  })
})

describe('markToNum', () => {
  it('round-trips', () => {
    expect(markToNum('nǚ')).toBe('nv3')
    expect(markToNum('ma')).toBe('ma5')
    expect(markToNum('zhōng')).toBe('zhong1')
  })
})

describe('parseInput', () => {
  it('accepts numbers with or without spaces', () => {
    expect(parseInput('ni3 hao3')).toEqual(['ni3', 'hao3'])
    expect(parseInput('Ni3Hao3')).toEqual(['ni3', 'hao3'])
    expect(parseInput('lu:4 lv4 lü4')).toEqual(['lv4', 'lv4', 'lv4'])
    expect(parseInput('ma ma1')).toEqual(['ma5', 'ma1'])
  })
  it('accepts tone marks and segments them', () => {
    expect(parseInput('nǐ hǎo')).toEqual(['ni3', 'hao3'])
    expect(parseInput('nǐhǎo')).toEqual(['ni3', 'hao3'])
    expect(parseInput('xièxie')).toEqual(['xie4', 'xie5'])
  })
  it('treats jv and ju as the same', () => {
    expect(parseInput('jv3')).toEqual(['ju3'])
  })
})

describe('compareSyllables', () => {
  it('reports initial, final and tone separately', () => {
    const r = compareSyllables(['zhong1', 'guo2'], ['zong1', 'guo3'])
    expect(r[0]).toMatchObject({ initialOk: false, finalOk: true, toneOk: true })
    expect(r[1]).toMatchObject({ initialOk: true, finalOk: true, toneOk: false })
    expect(isCorrect(compareSyllables(['ni3'], ['ni3']), ['ni3'])).toBe(true)
    expect(isCorrect(compareSyllables(['ni3', 'hao3'], ['ni3']), ['ni3'])).toBe(false)
  })
})

describe('applySandhi', () => {
  it('applies 3-3, 不 and 一 rules', () => {
    expect(applySandhi(['ni3', 'hao3'])).toEqual(['ni2', 'hao3'])
    expect(applySandhi(['bu4', 'shi4'], '不是')).toEqual(['bu2', 'shi4'])
    expect(applySandhi(['bu4', 'hao3'], '不好')).toEqual(['bu4', 'hao3'])
    expect(applySandhi(['yi1', 'ge4'], '一个')).toEqual(['yi2', 'ge4'])
    expect(applySandhi(['yi1', 'tian1'], '一天')).toEqual(['yi4', 'tian1'])
    expect(applySandhi(['wo3', 'hen3', 'hao3'])).toEqual(['wo2', 'hen2', 'hao3'])
    expect(applySandhi(['ni3', 'hao3', 'ni3', 'chi1'], '你好！你吃')).toEqual(['ni2', 'hao3', 'ni3', 'chi1'])
  })
})
