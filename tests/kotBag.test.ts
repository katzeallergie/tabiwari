import { describe, expect, it } from 'vitest'
import { KOT_EFFECTS } from '@shared/kot'
import { createBag } from '../src/client/lib/kotBag'

const IDS = KOT_EFFECTS.map((e) => e.id)

function seeded(seed: number) {
  let a = seed
  return () => {
    a = (a * 1664525 + 1013904223) % 4294967296
    return a / 4294967296
  }
}

describe('シャッフルバッグ（コットと遊ぶ）', () => {
  it('24 回のタップで全種類がちょうど 1 回ずつ出る', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const bag = createBag(IDS, seeded(seed))
      const drawn = Array.from({ length: IDS.length }, () => bag.next())
      expect(new Set(drawn).size).toBe(24)
      expect([...drawn].sort()).toEqual([...IDS].sort())
    }
  })

  it('48 回なら全種類が 2 回ずつ。混ぜ直しの境目で同じものが続けて出ない', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const bag = createBag(IDS, seeded(seed))
      const drawn = Array.from({ length: 96 }, () => bag.next())
      for (let round = 0; round < 4; round++) {
        expect(new Set(drawn.slice(round * 24, round * 24 + 24)).size).toBe(24)
      }
      for (let i = 1; i < drawn.length; i++) expect(drawn[i]).not.toBe(drawn[i - 1])
    }
  })

  it('1 種類だけでも止まらない', () => {
    const bag = createBag(['a'], seeded(3))
    expect([bag.next(), bag.next()]).toEqual(['a', 'a'])
  })
})
