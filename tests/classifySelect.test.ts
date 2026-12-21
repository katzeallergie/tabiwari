import { describe, expect, it } from 'vitest'
import type { ExpenseView } from '../src/shared/calc'
import type { Expense } from '../src/shared/types'
import {
  chunk,
  CLASSIFY_CHUNK,
  dayState,
  filterViews,
  groupByDate,
  isUnclassified,
  removeIds,
  restrictTo,
  runInChunks,
  selectionTotal,
  tagCounts,
  toggleDay,
  toggleId,
} from '../src/client/lib/classifySelect'
import { nextOrigin } from '../src/client/lib/navOrigin'

const exp = (id: string, p: Partial<Expense> = {}): Expense => ({
  id,
  payerId: 'm1',
  date: '2026-12-20',
  title: id,
  method: 'card',
  walletId: null,
  currency: 'EUR',
  amount: 100,
  confirmedJpy: null,
  shares: { m1: 100 },
  areaId: null,
  categoryId: null,
  tagIds: [],
  version: 1,
  createdAt: `2026-12-20T00:00:0${id.length}Z`,
  updatedAt: '',
  ...p,
})
const view = (e: Expense, jpy: number | null, status: ExpenseView['conv']['status'] = 'confirmed'): ExpenseView => ({ expense: e, conv: { jpy, status } })

describe('選択集合', () => {
  it('toggleId は元を変えず追加・削除する', () => {
    const a = new Set(['x'])
    const b = toggleId(a, 'y')
    expect([...a]).toEqual(['x'])
    expect([...b].sort()).toEqual(['x', 'y'])
    expect([...toggleId(b, 'x')]).toEqual(['y'])
  })

  it('日付ごとの全選択: 一部選択→全選択→全解除、他の日は不変', () => {
    const day = ['a', 'b', 'c']
    const other = new Set(['z'])
    expect(dayState(other, day)).toBe('none')
    const part = toggleId(other, 'a')
    expect(dayState(part, day)).toBe('some')
    const all = toggleDay(part, day)
    expect(dayState(all, day)).toBe('all')
    expect(all.has('z')).toBe(true)
    const none = toggleDay(all, day)
    expect(dayState(none, day)).toBe('none')
    expect([...none]).toEqual(['z'])
  })

  it('空の日は none で、全選択しても何も増えない', () => {
    expect(dayState(new Set(), [])).toBe('none')
    expect(toggleDay(new Set(['q']), []).size).toBe(1)
  })

  it('restrictTo は見えているものだけ残す', () => {
    expect([...restrictTo(new Set(['a', 'b', 'gone']), ['a', 'c', 'b'])].sort()).toEqual(['a', 'b'])
  })

  it('removeIds', () => {
    expect([...removeIds(new Set(['a', 'b', 'c']), ['a', 'c'])]).toEqual(['b'])
  })
})

describe('未分類フィルタと並び', () => {
  const full = exp('full', { areaId: 'ar', categoryId: 'ct' })
  const noArea = exp('noArea', { categoryId: 'ct' })
  const noCat = exp('noCat', { areaId: 'ar' })
  const none = exp('none')
  const views = [full, noArea, noCat, none].map((e) => view(e, 100))

  it('エリアかカテゴリのどちらかが未設定なら未分類（タグは見ない）', () => {
    expect([full, noArea, noCat, none].map(isUnclassified)).toEqual([false, true, true, true])
    expect(filterViews(views, true).map((v) => v.expense.id)).toEqual(['noArea', 'noCat', 'none'])
    expect(filterViews(views, false)).toHaveLength(4)
  })

  it('日付は新しい順、同じ日は登録の新しい順にグルーピング', () => {
    const g = groupByDate([
      view(exp('a', { date: '2026-12-19', createdAt: '2026-12-19T01:00:00Z' }), 1),
      view(exp('b', { date: '2026-12-20', createdAt: '2026-12-20T01:00:00Z' }), 1),
      view(exp('c', { date: '2026-12-20', createdAt: '2026-12-20T02:00:00Z' }), 1),
    ])
    expect(g.map((x) => x.date)).toEqual(['2026-12-20', '2026-12-19'])
    expect(g[0].items.map((v) => v.expense.id)).toEqual(['c', 'b'])
  })
})

describe('選択の合計', () => {
  it('円換算額は渡された conv をそのまま合算。換算待ちは除外して件数を返す', () => {
    const views = [view(exp('a'), 1000), view(exp('b'), 2500, 'cash'), view(exp('c'), null, 'pending'), view(exp('d'), 9999)]
    expect(selectionTotal(views, new Set(['a', 'b', 'c']))).toEqual({ count: 3, jpy: 3500, unconverted: 1, approximate: true })
    expect(selectionTotal(views, new Set(['a', 'd']))).toEqual({ count: 2, jpy: 10999, unconverted: 0, approximate: false })
    expect(selectionTotal(views, new Set())).toEqual({ count: 0, jpy: 0, unconverted: 0, approximate: false })
  })

  it('tagCounts は選択中の支出のタグだけ数える', () => {
    const list = [exp('a', { tagIds: ['t1', 't2'] }), exp('b', { tagIds: ['t1'] }), exp('c', { tagIds: ['t3'] })]
    const m = tagCounts(list, new Set(['a', 'b']))
    expect([...m.entries()].sort()).toEqual([
      ['t1', 2],
      ['t2', 1],
    ])
  })
})

describe('200件ごとの分割実行', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `id${i}`)

  it('境界: 199/200/201/400/401件', () => {
    expect(CLASSIFY_CHUNK).toBe(200)
    expect(chunk(ids(199)).map((c) => c.length)).toEqual([199])
    expect(chunk(ids(200)).map((c) => c.length)).toEqual([200])
    expect(chunk(ids(201)).map((c) => c.length)).toEqual([200, 1])
    expect(chunk(ids(400)).map((c) => c.length)).toEqual([200, 200])
    expect(chunk(ids(401)).map((c) => c.length)).toEqual([200, 200, 1])
    expect(chunk([])).toEqual([])
  })

  it('全チャンク成功なら done に全部入る（順序維持・重複なし）', async () => {
    const calls: number[] = []
    const r = await runInChunks(ids(450), async (c) => void calls.push(c.length))
    expect(calls).toEqual([200, 200, 50])
    expect(r.done).toEqual(ids(450))
    expect(r.failed).toEqual([])
    expect(r.error).toBeNull()
  })

  it('途中で失敗したらそこで止め、反映済みと未反映を分ける', async () => {
    let n = 0
    const r = await runInChunks(ids(450), async () => {
      if (++n === 2) throw new Error('boom')
    })
    expect(n).toBe(2)
    expect(r.done).toEqual(ids(200))
    expect(r.failed).toEqual(ids(450).slice(200))
    expect((r.error as Error).message).toBe('boom')
  })
})

describe('戻る先の記憶', () => {
  it('分類画面・編集画面どうしの移動では更新せず、外から来たときだけ更新', () => {
    expect(nextOrigin('/', '/report', '/classify')).toBe('/report')
    expect(nextOrigin('/report', '/classify', '/expense/x')).toBe('/report')
    expect(nextOrigin('/report', '/expense/x', '/classify')).toBe('/report')
    expect(nextOrigin('/report', '/classify', '/classify/flow')).toBe('/report')
    expect(nextOrigin('/report', '/classify/flow', '/settings')).toBe('/report')
    expect(nextOrigin('/report', '/settings', '/classify')).toBe('/settings')
    expect(nextOrigin('/', null, '/classify')).toBe('/')
  })
})
