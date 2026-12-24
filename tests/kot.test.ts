import { describe, expect, it } from 'vitest'
import {
  KOT_EFFECTS,
  KOT_TIER_LABEL,
  SPRITE_FRAMES,
  conditionTags,
  isKotId,
  kotById,
  methodTag,
  seasonTags,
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

const EXISTING_24 = [
  'dash', 'stroll', 'hello', 'sit', 'leap', 'nap', 'paw', 'flop', 'wake', 'read',
  'parcel', 'thief', 'bat', 'pounce', 'tumble', 'skate',
  'king', 'parade', 'giant', 'royal', 'morning', 'night', 'cash', 'card',
]
const NEW_IDS = ['startle', 'munch', 'suitcase', 'snow', 'castle', 'santa', 'legend']

describe('コットのカタログ', () => {
  it('既存 24 種の ID が変わらず（DB に保存されるため）、新しい演出が加わっている', () => {
    const ids = KOT_EFFECTS.map((e) => e.id)
    for (const id of EXISTING_24) expect(ids, id).toContain(id)
    for (const id of NEW_IDS) expect(ids, id).toContain(id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.length).toBeGreaterThanOrEqual(30)
    // 既存の並び（先頭 10 件=Normal）は変えない
    expect(ids.slice(0, 10)).toEqual(EXISTING_24.slice(0, 10))
  })

  it('5 段階のレア度の配分: Normal 10 / Rare 8 / Super 9 / Ultra 3 / Legendary 1。Ultra は 2 種以上、Legendary は 1 種以上', () => {
    const count = (t: number) => KOT_EFFECTS.filter((e) => e.tier === t).length
    expect([0, 1, 2, 3, 4].map(count)).toEqual([10, 8, 9, 3, 1])
    const free = (t: number) => KOT_EFFECTS.filter((e) => e.tier === t && !e.when).length
    expect(free(3)).toBeGreaterThanOrEqual(2)
    expect(free(4)).toBeGreaterThanOrEqual(1)
    expect(KOT_EFFECTS.filter((e) => e.tier === 4).map((e) => e.id)).toEqual(['legend'])
  })

  it('長さは Normal 850 / Rare 1250 / Super 1650 / Ultra 2000 / Legendary 2400ms（最長 2.5 秒以内）', () => {
    const want = [850, 1250, 1650, 2000, 2400]
    for (const e of KOT_EFFECTS) {
      expect(e.ms, e.id).toBe(want[e.tier])
      expect(e.ms).toBeLessThanOrEqual(2500)
    }
  })

  it('条件つきの演出は、既存 4 種（morning/night/cash/card）が Super Rare のまま、季節の 2 種が加わる', () => {
    const conditional = KOT_EFFECTS.filter((e) => e.when)
    expect(conditional.map((e) => [e.id, e.when, e.tier])).toEqual([
      ['morning', 'morning', 2],
      ['night', 'night', 2],
      ['cash', 'cash', 2],
      ['card', 'card', 2],
      ['snow', 'winter', 2],
      ['santa', 'xmas', 3],
    ])
  })

  it('すべての演出が既存のスプライトを指す。ID の判定ができる', () => {
    for (const e of KOT_EFFECTS) expect(SPRITE_FRAMES[e.sprite], e.id).toBeGreaterThan(0)
    expect(Object.keys(SPRITE_FRAMES)).toHaveLength(14)
    expect(isKotId('dash')).toBe(true)
    expect(isKotId('nope')).toBe(false)
    expect(kotById('royal')?.name).toBe('王様の着地')
    expect(KOT_TIER_LABEL[4]).toBe('レジェンド')
  })
})

describe('抽選', () => {
  it('レア度の境界: 0.60 / 0.85 / 0.95 / 0.99', () => {
    expect(tierOf(0)).toBe(0)
    expect(tierOf(0.59999)).toBe(0)
    expect(tierOf(0.6)).toBe(1)
    expect(tierOf(0.84999)).toBe(1)
    expect(tierOf(0.85)).toBe(2)
    expect(tierOf(0.94999)).toBe(2)
    expect(tierOf(0.95)).toBe(3)
    expect(tierOf(0.98999)).toBe(3)
    expect(tierOf(0.99)).toBe(4)
    expect(tierOf(0.999999)).toBe(4)
  })

  it('一様な乱数での出現割合は Normal 60% / Rare 25% / Super 10% / Ultra 4% / Legendary 1%', () => {
    const n = 10000
    const c = [0, 0, 0, 0, 0]
    for (let i = 0; i < n; i++) c[tierOf(i / n)] += 1
    expect(c).toEqual([6000, 2500, 1000, 400, 100])
  })

  it('レア度の中は一様。乱数が 1 に近くても範囲外にならない', () => {
    expect(pickKot([], [], seq(0.1, 0)).id).toBe('dash')
    expect(pickKot([], [], seq(0.1, 0.99999999)).id).toBe('read')
    expect(pickKot([], [], seq(0.7, 0)).id).toBe('parcel')
    expect(pickKot([], [], seq(0.7, 0.9999999)).id).toBe('munch')
    expect(pickKot([], [], seq(0.9, 0)).id).toBe('king')
    expect(pickKot([], [], seq(0.9, 0.9999999)).id).toBe('suitcase') // 条件なしの Super は 4 種
    expect(pickKot([], [], seq(0.97, 0.9999999)).id).toBe('castle') // 条件なしの Ultra は 2 種
    expect(pickKot([], [], seq(0.999, 0.9999999)).id).toBe('legend')
  })

  it('直近 3 件（古い順の末尾）は除外し、それより前は除外しない', () => {
    expect(pickKot(['dash', 'stroll', 'hello'], [], seq(0.1, 0)).id).toBe('sit')
    // 古い順: dash は 4 件前なので除外されない。直近 3 件は stroll, hello, sit
    expect(pickKot(['dash', 'stroll', 'hello', 'sit'], [], seq(0.1, 0)).id).toBe('dash')
    expect(pickKot(['dash', 'stroll', 'hello', 'sit'], [], seq(0.1, 0.2)).id).toBe('leap') // 候補 7 件の 2 番目
  })

  it('除外の対象は別のレア度の履歴には影響しない', () => {
    expect(pickKot(['dash', 'stroll', 'hello'], [], seq(0.7, 0)).id).toBe('parcel')
  })

  it('種類の少ないレア度で候補が尽きたら除外をゆるめる（Legendary は直前に出ても再び出る）', () => {
    expect(pickKot(['legend'], [], seq(0.999, 0)).id).toBe('legend')
    expect(pickKot(['legend', 'legend', 'legend'], [], seq(0.999, 0.5)).id).toBe('legend')
    expect(pickKot(['royal', 'castle'], [], seq(0.97, 0)).id).toBe('royal') // 2 種とも直近でも空にならない
  })

  it('条件付きの演出は、タグが無いと候補に入らない', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 1000; i++) seen.add(pickKot([], [], seq(0.9, i / 1000)).id)
    expect([...seen].sort()).toEqual(['giant', 'king', 'parade', 'suitcase'])
    const ultra = new Set<string>()
    for (let i = 0; i < 1000; i++) ultra.add(pickKot([], [], seq(0.97, i / 1000)).id)
    expect([...ultra].sort()).toEqual(['castle', 'royal'])
  })

  it('タグが揃うと、その演出だけが候補に加わる', () => {
    const idsFor = (tier: number, tags: KotCondition[]) => {
      const s = new Set<string>()
      for (let i = 0; i < 1000; i++) s.add(pickKot([], tags, seq(tier, i / 1000)).id)
      return [...s].sort()
    }
    expect(idsFor(0.9, ['morning'])).toEqual(['giant', 'king', 'morning', 'parade', 'suitcase'])
    expect(idsFor(0.9, ['night', 'card'])).toEqual(['card', 'giant', 'king', 'night', 'parade', 'suitcase'])
    expect(idsFor(0.9, ['morning', 'night', 'cash', 'card', 'winter'])).toHaveLength(9)
    expect(idsFor(0.97, ['xmas'])).toEqual(['castle', 'royal', 'santa'])
    expect(idsFor(0.97, ['winter'])).toEqual(['castle', 'royal'])
  })

  it('同じ演出が続けて出ない（実際の抽選を繰り返しても、候補に余裕があるレア度では直近 3 件と重ならない）', () => {
    const recent: string[] = []
    for (let i = 0; i < 500; i++) {
      const e = pickKot(recent, ['cash', 'morning'])
      if (e.tier <= 2) expect(recent.slice(-3)).not.toContain(e.id)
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

  it('季節: xmas は 12/20〜12/26、winter は 12〜2 月。日付が無い・壊れていれば空（従来どおり）', () => {
    expect(seasonTags('2026-12-24')).toEqual(['xmas', 'winter'])
    expect(seasonTags('2026-12-20')).toEqual(['xmas', 'winter'])
    expect(seasonTags('2026-12-26')).toEqual(['xmas', 'winter'])
    expect(seasonTags('2026-12-27')).toEqual(['winter'])
    expect(seasonTags('2026-12-19')).toEqual(['winter'])
    expect(seasonTags('2027-01-05')).toEqual(['winter'])
    expect(seasonTags('2027-02-28')).toEqual(['winter'])
    expect(seasonTags('2026-07-01')).toEqual([])
    for (const bad of [undefined, '', 'x', '2026-13-01', '2026-12-00', '12/24']) expect(seasonTags(bad as string | undefined)).toEqual([])
  })

  it('conditionTags の第 3 引数（現地日付）は省略可で、後方互換', () => {
    expect(conditionTags('card', 7, '2026-12-24')).toEqual(['card', 'morning', 'xmas', 'winter'])
    expect(conditionTags('card', 7)).toEqual(['card', 'morning'])
    expect(conditionTags('wallet', undefined, '2026-07-01')).toEqual([])
  })
})
