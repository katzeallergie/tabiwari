import { describe, expect, it } from 'vitest'
import { settle, settlementMessage, summarize } from '@shared/calc'
import {
  methodBreakdown,
  receiptBars,
  remainingCount,
  routeProgress,
  shouldCelebrateCompletion,
} from '@shared/journey'
import type { AppState, Exchange, Expense, Member } from '@shared/types'

const A = '00000000-0000-4000-8000-0000000000a1'
const B = '00000000-0000-4000-8000-0000000000a2'
const W = '00000000-0000-4000-8000-0000000000b1'
const members: Member[] = [
  { id: A, name: 'たつひこ', sortOrder: 0 },
  { id: B, name: 'ちか', sortOrder: 1 },
]
const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? '不明'
const even = { [A]: 50, [B]: 50 }
let n = 0

function exp(p: Partial<Expense>): Expense {
  n += 1
  return {
    id: `e${n}`,
    payerId: A,
    date: '2026-06-01',
    title: '',
    method: 'cash',
    walletId: null,
    currency: 'JPY',
    amount: 1000,
    confirmedJpy: null,
    shares: even,
    areaId: null,
    categoryId: null,
    tagIds: [],
    version: 1,
    createdAt: `2026-06-01T00:00:${String(n).padStart(2, '0')}Z`,
    updatedAt: '2026-06-01T00:00:00Z',
    ...p,
  }
}

function state(expenses: Expense[], exchanges: Exchange[] = [], rateMicro: number | null = 180_000_000): AppState {
  return {
    trip: { id: 't', name: '旅' },
    members,
    wallets: [{ id: W, name: 'Revolut', sortOrder: 0 }],
    expenses,
    exchanges,
    rates: rateMicro === null ? [] : [{ currency: 'EUR', rateMicro }],
    areas: [],
    categories: [],
    tags: [],
  }
}

const exchange = (p: Partial<Exchange>): Exchange => ({
  id: `x${++n}`,
  ownerId: A,
  date: '2026-06-01',
  jpyPaid: 18000,
  foreignAmount: 10000,
  currency: 'EUR',
  sourceWalletId: null,
  memo: '',
  version: 1,
  createdAt: '2026-06-01T00:00:00Z',
  updatedAt: '2026-06-01T00:00:00Z',
  ...p,
})

describe('精算の例（既存の calc.ts の結果を確認）', () => {
  it('A が 10000 円、B が 4000 円を払い、折半なら B → A に 3000 円', () => {
    const s = summarize(state([exp({ payerId: A, amount: 10000 }), exp({ payerId: B, amount: 4000 })]))
    expect(s.firm.transfer).toEqual({ from: B, to: A, amount: 3000 })
    // 両視点: A は受け取る、B は支払う
    expect(settlementMessage(s.firm, A, nameOf)).toMatchObject({ kind: 'receive', amount: 3000, text: 'ちかから受け取る' })
    expect(settlementMessage(s.firm, B, nameOf)).toMatchObject({ kind: 'pay', amount: 3000, text: 'たつひこに支払う' })
  })

  it('負担割合が A 6 : B 4 なら B → A に 1600 円', () => {
    const shares = { [A]: 60, [B]: 40 }
    const s = summarize(state([exp({ payerId: A, amount: 10000, shares }), exp({ payerId: B, amount: 4000, shares })]))
    expect(s.firm.transfer).toEqual({ from: B, to: A, amount: 1600 })
    expect(s.firm.members.map((m) => [m.paid, m.owed])).toEqual([
      [10000, 8400],
      [4000, 5600],
    ])
  })

  it('差額 0 なら方向なし', () => {
    const s = summarize(state([exp({ payerId: A, amount: 3000 }), exp({ payerId: B, amount: 3000 })]))
    expect(s.firm.transfer).toBeNull()
    expect(settlementMessage(s.firm, A, nameOf).kind).toBe('none')
    expect(settle([], members).transfer).toBeNull()
  })
})

describe('未確定の路線', () => {
  const e1 = exp({ method: 'card', currency: 'EUR', amount: 10000 }) // カード請求待ち → 暫定
  const e2 = exp({ method: 'cash', currency: 'EUR', amount: 5000, payerId: A }) // 両替が無い → 換算待ち
  const e3 = exp({ method: 'cash', currency: 'JPY', amount: 3000 })

  it('残数 = 暫定 + 換算待ち。確認済み割合は外貨の支出で数える', () => {
    const s = summarize(state([e1, e2, e3]))
    expect(s.counts).toMatchObject({ provisional: 1, pending: 1, confirmed: 1 })
    expect(remainingCount(s.counts)).toBe(2)
    expect(routeProgress(s.views)).toEqual({ total: 2, remaining: 2, ratio: 0 })
  })

  it('カード請求額を確定すると進み、取り消すと戻る', () => {
    const done = { ...e1, confirmedJpy: 18500 }
    const s = summarize(state([done, e2, e3]))
    expect(remainingCount(s.counts)).toBe(1)
    expect(routeProgress(s.views).ratio).toBe(0.5)
    const undone = summarize(state([{ ...done, confirmedJpy: null }, e2, e3]))
    expect(remainingCount(undone.counts)).toBe(2)
  })

  it('両替を登録して換算待ちが解消すると残数 0・割合 1', () => {
    const s = summarize(state([{ ...e1, confirmedJpy: 18500 }, e2, e3], [exchange({})]))
    expect(s.counts.pending).toBe(0)
    expect(remainingCount(s.counts)).toBe(0)
    expect(routeProgress(s.views)).toEqual({ total: 2, remaining: 0, ratio: 1 })
    expect(s.incomplete).toBe(false)
  })

  it('外貨の支出が無ければ割合は 1、レートが無いと暫定でなく換算待ちになる', () => {
    expect(routeProgress(summarize(state([e3])).views)).toEqual({ total: 0, remaining: 0, ratio: 1 })
    const noRate = summarize(state([e1], [], null))
    expect(noRate.counts.pending).toBe(1)
    expect(remainingCount(noRate.counts)).toBe(1)
  })
})

describe('完了の演出を出す条件', () => {
  const base = { prevRemaining: 2, nextRemaining: 0, ownAction: true, fetchOk: true, expenseCount: 3 }
  it('残数が正からゼロになった自分の操作で、集計取得が成功し、支出があるときだけ出す', () => {
    expect(shouldCelebrateCompletion(base)).toBe(true)
    expect(shouldCelebrateCompletion({ ...base, prevRemaining: 1 })).toBe(true)
  })
  it('初回表示（直前の残数が不明）・もともとゼロ・まだ残りがある・相手端末や削除・取得失敗・支出なしでは出さない', () => {
    expect(shouldCelebrateCompletion({ ...base, prevRemaining: null })).toBe(false)
    expect(shouldCelebrateCompletion({ ...base, prevRemaining: 0 })).toBe(false)
    expect(shouldCelebrateCompletion({ ...base, nextRemaining: 1 })).toBe(false)
    expect(shouldCelebrateCompletion({ ...base, ownAction: false })).toBe(false)
    expect(shouldCelebrateCompletion({ ...base, fetchOk: false })).toBe(false)
    expect(shouldCelebrateCompletion({ ...base, expenseCount: 0 })).toBe(false)
  })
})

describe('旅のレシートの集計', () => {
  const walletExp = exp({ method: 'wallet', walletId: W, currency: 'EUR', amount: 2000, payerId: B })
  const items = [
    exp({ method: 'cash', amount: 3000 }),
    exp({ method: 'card', currency: 'EUR', amount: 10000, confirmedJpy: 18500 }),
    exp({ method: 'card', currency: 'EUR', amount: 4000 }), // 暫定
    walletExp, // 外貨ウォレット（B の両替が無いので換算待ち）
    exp({ method: 'cash', currency: 'EUR', amount: 1000, payerId: A }),
  ]
  const s = summarize(state(items, [exchange({})]))

  it('確定分だけの集計は Home の「精算」の合計と一致する（暫定・換算待ちは含めない）', () => {
    const rows = methodBreakdown(s.views, [{ id: W, name: 'Revolut' }])
    expect(rows.reduce((a, r) => a + r.jpy, 0)).toBe(s.firm.total)
    expect(rows.map((r) => r.key)).toEqual(['card', 'cash'])
    expect(rows.find((r) => r.key === 'card')).toMatchObject({ label: 'カード', jpy: 18500, count: 1 })
  })

  it('暫定を含めると、暫定込みの合計と一致する', () => {
    const rows = methodBreakdown(s.views, [{ id: W, name: 'Revolut' }], true)
    expect(rows.reduce((a, r) => a + r.jpy, 0)).toBe(s.withProvisional.total)
  })

  it('ウォレット払いはウォレット名ごとに分け、換算できたものだけ数える', () => {
    const ex = exchange({ ownerId: B, sourceWalletId: W, jpyPaid: 36000, foreignAmount: 20000 })
    const s2 = summarize(state([walletExp], [ex]))
    const rows = methodBreakdown(s2.views, [{ id: W, name: 'Revolut' }])
    expect(rows).toEqual([{ key: `wallet:${W}`, label: 'Revolut', jpy: 3600, count: 1 }])
  })

  it('バーは支払った額と負担額を同じ尺度で並べる', () => {
    const t = summarize(state([exp({ payerId: A, amount: 10000 }), exp({ payerId: B, amount: 4000 })])).firm.members
    const [a, b] = receiptBars(t)
    expect(a).toMatchObject({ paid: 10000, owed: 7000, paidRatio: 1, owedRatio: 0.7 })
    expect(b).toMatchObject({ paid: 4000, owed: 7000, paidRatio: 0.4, owedRatio: 0.7 })
    expect(receiptBars([])).toEqual([])
    expect(receiptBars([{ memberId: A, paid: 0, owed: 0, diff: 0 }])[0]).toMatchObject({ paidRatio: 0, owedRatio: 0 })
  })
})
