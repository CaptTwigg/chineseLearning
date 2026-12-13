import { describe, expect, it } from 'vitest'
import type { Card } from 'ts-fsrs'
import { merge } from './sync'

const card = (reviewed: string, reps: number) => ({ due: new Date(), last_review: new Date(reviewed), reps }) as unknown as Card

describe('sync merge', () => {
  it('keeps the most recently reviewed card, unions logs, maxes practice time', () => {
    const local = {
      updatedAt: '2026-01-02T00:00:00Z',
      cards: { 'a|listen': card('2026-01-02', 3), 'b|listen': card('2026-01-01', 1) },
      log: [{ t: '2026-01-02T10:00:00Z', itemId: 'a', skill: 'listen' as const, correct: true }],
      practice: { '2026-01-01': 100, '2026-01-02': 50 },
    }
    const remote = {
      updatedAt: '2026-01-01T00:00:00Z',
      cards: { 'b|listen': card('2026-01-03', 5), 'c|speak': card('2026-01-01', 1) },
      log: [{ t: '2026-01-01T10:00:00Z', itemId: 'b', skill: 'listen' as const, correct: false }, local.log[0]],
      practice: { '2026-01-01': 300 },
    }
    const m = merge(local, remote)
    expect(Object.keys(m.cards!).sort()).toEqual(['a|listen', 'b|listen', 'c|speak'])
    expect(m.cards!['b|listen'].reps).toBe(5)
    expect(m.cards!['a|listen'].reps).toBe(3)
    expect(m.log).toHaveLength(2)
    expect(m.practice).toEqual({ '2026-01-01': 300, '2026-01-02': 50 })
  })

  it('propagates phrase deletions from the newer side but keeps phrases added later elsewhere', () => {
    const p = (ms: number) => ({ id: `mine-${ms.toString(36)}`, topic: 'mine' as const, kind: 'phrase' as const, hanzi: '', pinyin: 'ni3 hao3', en: 'hi', custom: true })
    const t0 = Date.parse('2026-01-01T00:00:00Z')
    const deleted = p(t0 - 1000)
    const addedLater = p(t0 + 5000)
    const local = { updatedAt: new Date(t0).toISOString(), myPhrases: [] }
    const remote = { updatedAt: new Date(t0 - 500).toISOString(), myPhrases: [deleted, addedLater] }
    expect(merge(local, remote).myPhrases!.map((x) => x.id)).toEqual([addedLater.id])
  })
})
