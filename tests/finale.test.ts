import { describe, expect, it } from 'vitest'
import type { KotCollection } from '../src/shared/kot'
import type { AppState, Area, Expense, Member } from '../src/shared/types'
import { buildFinale, finaleEntry, localToday, periodLabel, pickFavoriteKot } from '../src/client/lib/finale'

const A = 'a'
const B = 'b'
const members: Member[] = [
  { id: A, name: 'あ', sortOrder: 0 },
  { id: B, name: 'い', sortOrder: 1 },
]
const area = (p: Partial<Area> & Pick<Area, 'id' | 'kind' | 'name'>): Area => ({ parentId: null, flag: null, note: null, sortOrder: 0, archivedAt: null, ...p })
const areas: Area[] = [
  area({ id: 'de', kind: 'country', name: 'ドイツ', flag: 'DE' }),
  area({ id: 'berlin', kind: 'city', name: 'ベルリン', parentId: 'de' }),
  area({ id: 'dresden', kind: 'city', name: 'ドレスデン', parentId: 'de' }),
  area({ id: 'common', kind: 'common', name: '共通・移動' }),
]
let n = 0
const exp = (p: Partial<Expense>): Expense => ({
  id: `e${++n}`,
  payerId: A,
  date: '2026-12-21',
  title: 't',
  method: 'cash',
  walletId: null,
  currency: 'JPY',
  amount: 1000,
  confirmedJpy: null,
  shares: { [A]: 50, [B]: 50 },
  areaId: null,
  categoryId: null,
  tagIds: [],
  createdBy: null,
  version: 1,
  createdAt: `2026-12-21T00:00:${String(n).padStart(2, '0')}Z`,
  updatedAt: '2026-12-21T00:00:00Z',
  ...p,
})
const state = (expenses: Expense[]): AppState => ({
  trip: { id: 't', name: '旅', startDate: '2026-12-20', endDate: '2026-12-29', timezone: 'Europe/Berlin' },
  members,
  wallets: [],
  expenses,
  exchanges: [],
  rates: [],
  areas,
  categories: [],
  tags: [],
})

describe('表示条件（帰国日以降）', () => {
  const trip = { endDate: '2026-12-29', timezone: 'Europe/Berlin' }
  it('現地日付で帰国日の前後を判定する', () => {
    expect(finaleEntry(trip, new Date('2026-12-28T22:59:00Z')).kind).toBe('before') // 現地 12/28 23:59
    expect(finaleEntry(trip, new Date('2026-12-28T23:00:00Z')).kind).toBe('open') // 現地 12/29 00:00
    expect(finaleEntry(trip, new Date('2027-01-05T00:00:00Z')).kind).toBe('open')
  })
  it('日本時間ではもう帰国日でも、現地が前日なら出さない', () => {
    expect(localToday('Europe/Berlin', new Date('2026-12-28T20:00:00Z'))).toBe('2026-12-28')
    expect(localToday('Asia/Tokyo', new Date('2026-12-28T20:00:00Z'))).toBe('2026-12-29')
    expect(finaleEntry(trip, new Date('2026-12-28T20:00:00Z')).kind).toBe('before')
  })
  it('帰国日が未設定・壊れているときは none。タイムゾーンが不正でも落ちない', () => {
    expect(finaleEntry({ endDate: null }, new Date()).kind).toBe('none')
    expect(finaleEntry({ endDate: 'x' }, new Date()).kind).toBe('none')
    expect(() => localToday('Nowhere/Land', new Date())).not.toThrow()
  })
  it('期間の表記', () => {
    expect(periodLabel('2026-12-20', '2026-12-29')).toBe('12/20〜12/29')
    expect(periodLabel(null, '2026-12-29')).toBe('12/29')
    expect(periodLabel(null, null)).toBeNull()
  })
})

describe('最もよく出会ったコット', () => {
  const f = (effectId: string, count: number, firstAt: string) => ({ effectId, count, firstAt, firstAreaId: null, firstAreaName: null, firstAreaFlag: null, firstSeen: false })
  it('count 最大。同数なら先に出会った方', () => {
    const c: KotCollection = { found: [f('dash', 3, '2026-12-22T00:00:00Z'), f('sit', 3, '2026-12-21T00:00:00Z'), f('nap', 1, '2026-12-20T00:00:00Z')] }
    expect(pickFavoriteKot(c)).toMatchObject({ effectId: 'sit', count: 3 })
  })
  it('なし・未知の id だけなら null', () => {
    expect(pickFavoriteKot(null)).toBeNull()
    expect(pickFavoriteKot({ found: [f('nope', 9, 'x')] })).toBeNull()
  })
})

describe('フィナーレの集計', () => {
  it('訪問都市数は支出に登録された都市の種類数（共通・移動と未分類は数えない）', () => {
    const d = buildFinale(
      state([exp({ areaId: 'berlin' }), exp({ areaId: 'berlin' }), exp({ areaId: 'dresden' }), exp({ areaId: 'common' }), exp({ areaId: null })]),
    )
    expect(d.cityCount).toBe(2)
    expect(d.route.map((r) => r.name)).toEqual(['ベルリン', 'ドレスデン'])
    expect(d.count).toBe(5)
    expect(d.total).toBe(5000)
  })

  it('最高額は円換算できるものだけ。換算待ちは除く', () => {
    const d = buildFinale(
      state([
        exp({ title: 'small', amount: 500 }),
        exp({ title: 'big', amount: 9000, areaId: 'berlin', date: '2026-12-22' }),
        exp({ title: 'eur-pending', currency: 'EUR', method: 'card', amount: 99999999 }), // レート無し → 換算待ち
      ]),
    )
    expect(d.top).toMatchObject({ title: 'big', jpy: 9000, areaName: 'ベルリン', date: '2026-12-22', approx: false })
  })

  it('支出が無ければ top は null', () => {
    const d = buildFinale(state([]))
    expect(d.top).toBeNull()
    expect(d.count).toBe(0)
    expect(d.cityCount).toBe(0)
  })

  it('登録件数は createdBy で数え、null は記録なし（支払者で水増ししない）', () => {
    const d = buildFinale(state([exp({ createdBy: A, payerId: B }), exp({ createdBy: A }), exp({ createdBy: B }), exp({ createdBy: null, payerId: A }), exp({ createdBy: 'ghost' })]))
    expect(d.creators.members.map((m) => m.count)).toEqual([2, 1])
    expect(d.creators.unknown).toBe(2)
    expect(d.creators.allUnknown).toBe(false)
  })

  it('全部 null なら allUnknown', () => {
    const d = buildFinale(state([exp({ createdBy: null }), exp({ createdBy: null })]))
    expect(d.creators.allUnknown).toBe(true)
    expect(d.creators.members.every((m) => m.count === 0)).toBe(true)
  })

  it('精算は確定分で、未確定は別枠', () => {
    const d = buildFinale(
      state([
        exp({ payerId: A, amount: 1000 }),
        exp({ payerId: A, currency: 'EUR', method: 'card', amount: 1000 }), // レート無し → 換算待ち
      ]),
    )
    expect(d.settlement.transfer).toEqual({ fromName: 'い', toName: 'あ', amount: 500 })
    expect(d.settlement.incomplete).toBe(true)
    expect(d.settlement.pendingCount).toBe(1)
  })

  it('都市・用途がすべて未分類のとき印が立つ', () => {
    const d = buildFinale(state([exp({}), exp({})]))
    expect(d.onlyUnclassifiedCities).toBe(true)
    expect(d.onlyUnclassifiedCategories).toBe(true)
    expect(d.cityCount).toBe(0)
  })
})
