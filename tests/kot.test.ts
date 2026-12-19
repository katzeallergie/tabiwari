import { describe, expect, it } from 'vitest'
import {
  KOT_EFFECTS,
  SPRITE_FRAMES,
  conditionTags,
  isKotId,
  kotById,
  methodTag,
  pickKot,
  tierOf,
  timeTag,
  type KotCondition,
} from '@shared/kot'

/** 与えた値を順に返し、尽きたら最後の値を返す乱数 */
const seq = (...v: number[]) => {
  let i = 0
  return () => v[Math.min(i++, v.length - 1)]
}

describe('コットのカタログ', () => {
  it('24 種類で、安定した ID が変わらない（DB に保存されるため）', () => {
    expect(KOT_EFFECTS.map((e) => e.id)).toEqual([
      'dash', 'stroll', 'hello', 'sit', 'leap', 'nap', 'paw', 'flop', 'wake', 'read',
      'parcel', 'thief', 'bat', 'pounce', 'tumble', 'skate',
      'king', 'parade', 'giant', 'royal', 'morning', 'night', 'cash', 'card',
    ])
    expect(new Set(KOT_EFFECTS.map((e) => e.id)).size).toBe(24)
  })

  it('グループは 通常 10 / レア 6 / 特別 8（条件付き 4 種を含む）で、長さは 850 / 1250 / 1650ms（最長 2 秒以内）', () => {
    const count = (t: number) => KOT_EFFECTS.filter((e) => e.tier === t).length
    expect([count(0), count(1), count(2)]).toEqual([10, 6, 8])
    for (const e of KOT_EFFECTS) {
      expect(e.ms).toBe(e.tier === 0 ? 850 : e.tier === 1 ? 1250 : 1650)
      expect(e.ms).toBeLessThanOrEqual(2000)
    }
    const conditional = KOT_EFFECTS.filter((e) => e.when)
    expect(conditional.map((e) => [e.id, e.when, e.tier])).toEqual([
      ['morning', 'morning', 2],
      ['night', 'night', 2],
      ['cash', 'cash', 2],
      ['card', 'card', 2],
    ])
  })

  it('すべての演出が既存のスプライトを指す。ID の判定ができる', () => {
    for (const e of KOT_EFFECTS) expect(SPRITE_FRAMES[e.sprite], e.id).toBeGreaterThan(0)
    expect(Object.keys(SPRITE_FRAMES)).toHaveLength(14)
    expect(isKotId('dash')).toBe(true)
    expect(isKotId('nope')).toBe(false)
    expect(kotById('royal')?.name).toBe('王様の着地')
  })
})

describe('抽選', () => {
  it('グループ確率の境界: 0.7 未満=通常、0.95 未満=レア、それ以上=特別', () => {
    expect(tierOf(0)).toBe(0)
    expect(tierOf(0.69999)).toBe(0)
    expect(tierOf(0.7)).toBe(1)
    expect(tierOf(0.94999)).toBe(1)
    expect(tierOf(0.95)).toBe(2)
    expect(tierOf(0.999999)).toBe(2)
  })

  it('一様な乱数での出現割合は 通常 70% / レア 25% / 特別 5%', () => {
    const n = 10000
    const c = [0, 0, 0]
    for (let i = 0; i < n; i++) c[tierOf(i / n)] += 1
    expect(c).toEqual([7000, 2500, 500])
  })

  it('グループの中は一様。乱数が 1 に近くても範囲外にならない', () => {
    expect(pickKot([], [], seq(0.1, 0)).id).toBe('dash')
    expect(pickKot([], [], seq(0.1, 0.99999999)).id).toBe('read')
    expect(pickKot([], [], seq(0.8, 0)).id).toBe('parcel')
    expect(pickKot([], [], seq(0.8, 0.9999999)).id).toBe('skate')
    expect(pickKot([], [], seq(0.999, 0.9999999)).id).toBe('royal') // 条件なしの特別は 4 種
  })

  it('直近 3 件（古い順の末尾）は除外し、それより前は除外しない', () => {
    expect(pickKot(['dash', 'stroll', 'hello'], [], seq(0.1, 0)).id).toBe('sit')
    // 古い順: dash は 4 件前なので除外されない。直近 3 件は stroll, hello, sit
    expect(pickKot(['dash', 'stroll', 'hello', 'sit'], [], seq(0.1, 0)).id).toBe('dash')
    expect(pickKot(['dash', 'stroll', 'hello', 'sit'], [], seq(0.1, 0.2)).id).toBe('leap') // 候補 7 件の 2 番目
  })

  it('除外の対象は別グループの履歴には影響しない', () => {
    expect(pickKot(['dash', 'stroll', 'hello'], [], seq(0.8, 0)).id).toBe('parcel')
  })

  it('条件付きの 4 種は、タグが無いと特別枠に入らない', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 1000; i++) seen.add(pickKot([], [], seq(0.99, i / 1000)).id)
    expect([...seen].sort()).toEqual(['giant', 'king', 'parade', 'royal'])
  })

  it('タグが揃うと、その演出だけが特別枠の候補に加わる', () => {
    const idsFor = (tags: KotCondition[]) => {
      const s = new Set<string>()
      for (let i = 0; i < 1000; i++) s.add(pickKot([], tags, seq(0.99, i / 1000)).id)
      return [...s].sort()
    }
    expect(idsFor(['morning'])).toEqual(['giant', 'king', 'morning', 'parade', 'royal'])
    expect(idsFor(['night', 'card'])).toEqual(['card', 'giant', 'king', 'night', 'parade', 'royal'])
    expect(idsFor(['morning', 'night', 'cash', 'card'])).toHaveLength(8)
  })

  it('同じ演出が続けて出ない（実際の抽選を繰り返しても直近 3 件と重ならない）', () => {
    const recent: string[] = []
    for (let i = 0; i < 500; i++) {
      const e = pickKot(recent, ['cash', 'morning'])
      expect(recent.slice(-3)).not.toContain(e.id)
      recent.push(e.id)
    }
  })
})

describe('条件タグ', () => {
  it('時間帯: 5〜9 時台は morning、22〜4 時台は night、それ以外はなし', () => {
    const table: [number, 'morning' | 'night' | null][] = [
      [0, 'night'], [3, 'night'], [4, 'night'], [5, 'morning'], [7, 'morning'], [9, 'morning'],
      [10, null], [12, null], [21, null], [22, 'night'], [23, 'night'],
    ]
    for (const [h, want] of table) expect(timeTag(h), `${h}時`).toBe(want)
    for (const bad of [-1, 24, 1.5, Number.NaN]) expect(timeTag(bad)).toBeNull()
  })

  it('支払い方法: cash / card は今回の支払い方法のみ。外貨ウォレットは対象外', () => {
    expect(methodTag('cash')).toBe('cash')
    expect(methodTag('card')).toBe('card')
    expect(methodTag('wallet')).toBeNull()
    expect(conditionTags('card', 7)).toEqual(['card', 'morning'])
    expect(conditionTags('cash', 23)).toEqual(['cash', 'night'])
    expect(conditionTags('wallet', 12)).toEqual([])
    expect(conditionTags('wallet', undefined)).toEqual([])
  })
})
