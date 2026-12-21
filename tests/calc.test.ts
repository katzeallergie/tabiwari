import { describe, expect, it } from 'vitest'
import {
  convertExpense,
  exchangeStats,
  presetShares,
  settle,
  settlementMessage,
  splitAmount,
  summarize,
} from '@shared/calc'
import { formatRate, mulDivRound, parseMinor, parseRateMicro } from '@shared/money'
import type { AppState, Exchange, Expense, Member } from '@shared/types'

const A = '00000000-0000-4000-8000-0000000000a1'
const B = '00000000-0000-4000-8000-0000000000a2'
const members: Member[] = [
  { id: A, name: 'たつひこ', sortOrder: 0 },
  { id: B, name: 'ちか', sortOrder: 1 },
]
const even = { [A]: 50, [B]: 50 }
let seq = 0

function exp(p: Partial<Expense>): Expense {
  seq += 1
  return {
    id: `e${seq}`,
    payerId: A,
    date: '2026-06-01',
    title: '',
    method: 'card',
    walletId: null,
    currency: 'JPY',
    amount: 1000,
    confirmedJpy: null,
    shares: even,
    areaId: null,
    categoryId: null,
    tagIds: [],
    version: 1,
    createdAt: '',
    updatedAt: '',
    ...p,
  }
}
function exch(p: Partial<Exchange>): Exchange {
  seq += 1
  return {
    id: `x${seq}`,
    ownerId: A,
    date: '2026-06-01',
    jpyPaid: 30000,
    foreignAmount: 16500,
    currency: 'EUR',
    sourceWalletId: null,
    memo: '',
    version: 1,
    createdAt: '',
    updatedAt: '',
    ...p,
  }
}
function state(expenses: Expense[], exchanges: Exchange[] = [], rates: AppState['rates'] = []): AppState {
  return { trip: { id: 't', name: 'x' }, members, wallets: [], expenses, exchanges, rates, areas: [], categories: [], tags: [] }
}

describe('精算', () => {
  it('50:50: 一方が全額払うと半額を受け取る', () => {
    const s = settle([{ payerId: A, jpy: 10000, shares: even }], members)
    expect(s.transfer).toEqual({ from: B, to: A, amount: 5000 })
  })

  it('60:40 と 40:60', () => {
    const s1 = settle([{ payerId: A, jpy: 10000, shares: presetShares('60:40', members) }], members)
    expect(s1.members.map((m) => m.owed)).toEqual([6000, 4000])
    expect(s1.transfer).toEqual({ from: B, to: A, amount: 4000 })
    const s2 = settle([{ payerId: A, jpy: 10000, shares: presetShares('40:60', members) }], members)
    expect(s2.members.map((m) => m.owed)).toEqual([4000, 6000])
    expect(s2.transfer).toEqual({ from: B, to: A, amount: 6000 })
  })

  it('個人負担の立て替え: 相手のみ負担なら全額が精算対象', () => {
    const s = settle([{ payerId: A, jpy: 3000, shares: presetShares('second-only', members) }], members)
    expect(s.transfer).toEqual({ from: B, to: A, amount: 3000 })
    // 自分のみ負担を自分が払えば精算なし
    const s2 = settle([{ payerId: A, jpy: 3000, shares: presetShares('first-only', members) }], members)
    expect(s2.transfer).toBeNull()
  })

  it('1円単位の端数: 負担額の合計は必ず対象額と一致し、余りは固定順', () => {
    expect(splitAmount(1001, even, [A, B])).toEqual({ [A]: 501, [B]: 500 })
    expect(splitAmount(1, even, [A, B])).toEqual({ [A]: 1, [B]: 0 })
    // 余りは負担割合0のメンバーには配らない
    expect(splitAmount(1, presetShares('second-only', members), [A, B])).toEqual({ [A]: 0, [B]: 1 })
    for (let total = 0; total < 500; total++) {
      for (const p of ['50:50', '60:40', '40:60', 'first-only', 'second-only'] as const) {
        const r = splitAmount(total, presetShares(p, members), [A, B])
        expect(r[A] + r[B]).toBe(total)
      }
    }
  })

  it('双方の支払いを相殺する', () => {
    const s = settle(
      [
        { payerId: A, jpy: 20000, shares: even },
        { payerId: B, jpy: 10000, shares: even },
      ],
      members,
    )
    expect(s.transfer).toEqual({ from: B, to: A, amount: 5000 })
    expect(s.members.map((m) => m.diff)).toEqual([5000, -5000])
  })

  it('閲覧者によって表示が変わる', () => {
    const s = settle([{ payerId: B, jpy: 13740, shares: even }], members)
    const name = (id: string) => members.find((m) => m.id === id)!.name
    expect(settlementMessage(s, B, name)).toMatchObject({ kind: 'receive', amount: 6870, text: 'たつひこから受け取る' })
    expect(settlementMessage(s, A, name)).toMatchObject({ kind: 'pay', amount: 6870, text: 'ちかに支払う' })
  })
})

describe('両替レート', () => {
  it('単一の両替: 30,000円 → 165ユーロ ≒ 181.82円/EUR', () => {
    const stats = exchangeStats([exch({ jpyPaid: 30000, foreignAmount: 16500 })])
    expect(formatRate(stats[0].jpyPaid, stats[0].foreignAmount)).toBe('181.82')
  })

  it('複数の両替は加重平均（算術平均ではない）: 50,000円 ÷ 270EUR ≒ 185.19', () => {
    const stats = exchangeStats([
      exch({ jpyPaid: 30000, foreignAmount: 16500 }),
      exch({ jpyPaid: 20000, foreignAmount: 10500 }),
    ])
    expect(stats).toHaveLength(1)
    expect(stats[0]).toMatchObject({ jpyPaid: 50000, foreignAmount: 27000 })
    expect(formatRate(50000, 27000)).toBe('185.19')
    // 算術平均 (181.82+190.48)/2=186.15 とは異なる
    expect(formatRate(50000, 27000)).not.toBe('186.15')
  })

  it('メンバー別・通貨別に分かれる', () => {
    const stats = exchangeStats([
      exch({ ownerId: A, currency: 'EUR', jpyPaid: 18000, foreignAmount: 10000 }),
      exch({ ownerId: B, currency: 'EUR', jpyPaid: 19000, foreignAmount: 10000 }),
      exch({ ownerId: A, currency: 'CZK', jpyPaid: 10000, foreignAmount: 100000 }),
    ])
    expect(stats).toHaveLength(3)
  })
})

describe('円換算', () => {
  const stats = (xs: Exchange[]) => exchangeStats(xs)

  it('現金は支払者×通貨の加重平均レートで換算（相手の両替は使わない）', () => {
    const xs = stats([
      exch({ ownerId: A, jpyPaid: 18000, foreignAmount: 10000 }), // 180円/EUR
      exch({ ownerId: B, jpyPaid: 20000, foreignAmount: 10000 }), // 200円/EUR
    ])
    expect(convertExpense(exp({ method: 'cash', currency: 'EUR', amount: 5000, payerId: A }), xs, {})).toEqual({
      status: 'cash',
      jpy: 9000,
    })
    expect(convertExpense(exp({ method: 'cash', currency: 'EUR', amount: 5000, payerId: B }), xs, {})).toEqual({
      status: 'cash',
      jpy: 10000,
    })
  })

  it('両替履歴の変更で現金支出の換算額が再計算される', () => {
    const e = exp({ method: 'cash', currency: 'EUR', amount: 10000 })
    const before = summarize(state([e], [exch({ jpyPaid: 18000, foreignAmount: 10000 })])).views[0].conv
    expect(before.jpy).toBe(18000)
    const added = summarize(
      state([e], [exch({ jpyPaid: 18000, foreignAmount: 10000 }), exch({ jpyPaid: 20000, foreignAmount: 10000 })]),
    ).views[0].conv
    expect(added.jpy).toBe(19000)
    const removed = summarize(state([e], [])).views[0].conv
    expect(removed).toEqual({ status: 'pending', jpy: null })
  })

  it('カード: 暫定レート → 確定額 → 取り消しで暫定に戻る。確定額は暫定レートに影響されない', () => {
    const rates = [{ currency: 'EUR' as const, rateMicro: 180_000_000 }]
    const base = exp({ method: 'card', currency: 'EUR', amount: 5000 })
    expect(summarize(state([base], [], rates)).views[0].conv).toEqual({ status: 'provisional', jpy: 9000 })
    const confirmed = { ...base, confirmedJpy: 9321 }
    expect(summarize(state([confirmed], [], rates)).views[0].conv).toEqual({ status: 'confirmed', jpy: 9321 })
    expect(summarize(state([confirmed], [], [{ currency: 'EUR', rateMicro: 1_000_000 }])).views[0].conv.jpy).toBe(9321)
    // 修正
    expect(summarize(state([{ ...confirmed, confirmedJpy: 9400 }], [], rates)).views[0].conv.jpy).toBe(9400)
    // 取り消し
    expect(summarize(state([{ ...confirmed, confirmedJpy: null }], [], rates)).views[0].conv.status).toBe('provisional')
  })

  it('カードの暫定レートと現金の両替レートは分離されている', () => {
    const rates = [{ currency: 'EUR' as const, rateMicro: 150_000_000 }]
    const xs = [exch({ jpyPaid: 18000, foreignAmount: 10000 })]
    const s = summarize(
      state(
        [
          exp({ method: 'card', currency: 'EUR', amount: 10000 }),
          exp({ method: 'cash', currency: 'EUR', amount: 10000 }),
        ],
        xs,
        rates,
      ),
    )
    expect(s.views.map((v) => v.conv.jpy)).toEqual([15000, 18000])
  })

  it('レート未設定でも集計できる: 換算待ちは円換算合計から除外され、件数と現地金額が分かる', () => {
    const s = summarize(
      state([
        exp({ method: 'card', currency: 'EUR', amount: 5000 }),
        exp({ method: 'cash', currency: 'CZK', amount: 30000 }),
        exp({ method: 'cash', currency: 'CZK', amount: 20000 }),
        exp({ currency: 'JPY', amount: 4000 }),
      ]),
    )
    expect(s.counts).toEqual({ confirmed: 1, cash: 0, provisional: 0, pending: 3 })
    expect(s.pendingByCurrency).toEqual({ EUR: 5000, CZK: 50000 })
    expect(s.firm.total).toBe(4000)
    expect(s.incomplete).toBe(true)
  })

  it('確定済みの精算と暫定込みの精算を区別する', () => {
    const rates = [{ currency: 'EUR' as const, rateMicro: 180_000_000 }]
    const s = summarize(
      state(
        [
          exp({ currency: 'JPY', amount: 10000, payerId: A }),
          exp({ method: 'card', currency: 'EUR', amount: 10000, payerId: B }), // 暫定 18000
        ],
        [],
        rates,
      ),
    )
    expect(s.firm.transfer).toEqual({ from: B, to: A, amount: 5000 })
    expect(s.withProvisional.transfer).toEqual({ from: A, to: B, amount: 4000 })
    expect(s.incomplete).toBe(true)
  })

  it('複数通貨の集計（円換算後に合算）', () => {
    const s = summarize(
      state(
        [
          exp({ currency: 'JPY', amount: 2000 }),
          exp({ method: 'card', currency: 'EUR', amount: 1000, confirmedJpy: 1850 }),
          exp({ method: 'cash', currency: 'CZK', amount: 10000 }),
        ],
        [exch({ currency: 'CZK', jpyPaid: 750, foreignAmount: 10000 })],
      ),
    )
    expect(s.firm.total).toBe(2000 + 1850 + 750)
    expect(s.incomplete).toBe(false)
  })
})

describe('外貨ウォレット', () => {
  const REV = 'w-revolut'
  const WISE = 'w-wise'
  const wallet = (p: Partial<Expense>) => exp({ method: 'wallet', currency: 'EUR', amount: 10000, walletId: REV, ...p })

  it('取得先（現金/ウォレット）ごとに加重平均レートを分ける', () => {
    const stats = exchangeStats([
      exch({ jpyPaid: 18000, foreignAmount: 10000 }), // 現金 180
      exch({ jpyPaid: 19000, foreignAmount: 10000, sourceWalletId: REV }), // Revolut 190
      exch({ jpyPaid: 21000, foreignAmount: 10000, sourceWalletId: REV }), // Revolut 計 200
      exch({ jpyPaid: 17000, foreignAmount: 10000, sourceWalletId: WISE }), // Wise 170
    ])
    expect(stats).toHaveLength(3)
    expect(stats.find((s) => s.walletId === null)).toMatchObject({ jpyPaid: 18000 })
    expect(stats.find((s) => s.walletId === REV)).toMatchObject({ jpyPaid: 40000, foreignAmount: 20000 })
    expect(stats.find((s) => s.walletId === WISE)).toMatchObject({ jpyPaid: 17000 })
  })

  it('ウォレット払いは、そのウォレットのレートで換算される（現金・他のウォレットのレートは使わない）', () => {
    const xs = exchangeStats([
      exch({ jpyPaid: 18000, foreignAmount: 10000 }),
      exch({ jpyPaid: 20000, foreignAmount: 10000, sourceWalletId: REV }),
      exch({ jpyPaid: 17000, foreignAmount: 10000, sourceWalletId: WISE }),
    ])
    expect(convertExpense(wallet({}), xs, {})).toEqual({ status: 'cash', jpy: 20000 })
    expect(convertExpense(wallet({ walletId: WISE }), xs, {})).toEqual({ status: 'cash', jpy: 17000 })
    expect(convertExpense(exp({ method: 'cash', currency: 'EUR', amount: 10000 }), xs, {})).toEqual({ status: 'cash', jpy: 18000 })
  })

  it('メンバーごとにも分かれる（相手のウォレットのレートは使わない）', () => {
    const xs = exchangeStats([exch({ ownerId: B, jpyPaid: 20000, foreignAmount: 10000, sourceWalletId: REV })])
    expect(convertExpense(wallet({ payerId: A }), xs, {}).status).toBe('pending')
    expect(convertExpense(wallet({ payerId: B }), xs, {}).jpy).toBe(20000)
  })

  it('実際の円負担額（自動両替）があれば、両替履歴より優先される', () => {
    const xs = exchangeStats([exch({ jpyPaid: 20000, foreignAmount: 10000, sourceWalletId: REV })])
    expect(convertExpense(wallet({ confirmedJpy: 18765 }), xs, {})).toEqual({ status: 'confirmed', jpy: 18765 })
    // 両替履歴が無くても、実額があれば確定
    expect(convertExpense(wallet({ confirmedJpy: 18765 }), [], {})).toEqual({ status: 'confirmed', jpy: 18765 })
    // 実額の取り消しで両替レートに戻る
    expect(convertExpense(wallet({ confirmedJpy: null }), xs, {})).toEqual({ status: 'cash', jpy: 20000 })
  })

  it('両替履歴も実額も無ければ換算待ち。カードの暫定レートは使わない', () => {
    const rates = { EUR: 180_000_000 }
    expect(convertExpense(wallet({}), [], rates)).toEqual({ status: 'pending', jpy: null })
  })

  it('既存の両替履歴（取得先なし）は現金として扱われ、ウォレット払いには使われない', () => {
    const legacy = exch({})
    delete (legacy as Partial<Exchange>).sourceWalletId // 旧データ相当
    const xs = exchangeStats([legacy])
    expect(xs[0].walletId).toBeNull()
    expect(convertExpense(exp({ method: 'cash', currency: 'EUR', amount: 16500 }), xs, {}).jpy).toBe(30000)
    expect(convertExpense(wallet({}), xs, {}).status).toBe('pending')
  })

  it('ウォレットのチャージ・両替は支出に含まれない（精算は支出だけで決まる）', () => {
    const s = summarize(
      state(
        [wallet({ confirmedJpy: 5000 })],
        [exch({ jpyPaid: 100000, foreignAmount: 50000, sourceWalletId: REV })],
      ),
    )
    expect(s.firm.total).toBe(5000)
  })

  it('精算: ウォレット払いも現金と同じ精算ロジックを通る', () => {
    const xs = [exch({ ownerId: A, jpyPaid: 20000, foreignAmount: 10000, sourceWalletId: REV })]
    const s = summarize(state([wallet({ payerId: A, amount: 5000 })], xs))
    expect(s.firm.transfer).toEqual({ from: B, to: A, amount: 5000 })
  })
})

describe('金額の入力と丸め', () => {
  it('最小単位の整数に変換し、浮動小数点の誤差を出さない', () => {
    expect(parseMinor('0.1', 'EUR')).toBe(10)
    expect(parseMinor('19.99', 'EUR')).toBe(1999)
    expect(parseMinor('1,234.5', 'CZK')).toBe(123450)
    expect(parseMinor('1.234', 'EUR')).toBeNull()
    expect(parseMinor('12.5', 'JPY')).toBeNull()
    expect(parseMinor('abc', 'EUR')).toBeNull()
    expect(parseMinor('１２３', 'JPY')).toBe(123)
  })
  it('四捨五入は1円単位（0.5は切り上げ）', () => {
    expect(mulDivRound(1, 1, 2)).toBe(1)
    expect(mulDivRound(1, 1, 3)).toBe(0)
    expect(mulDivRound(5000, 30000, 16500)).toBe(9091)
  })
  it('暫定レートは文字列から厳密に変換', () => {
    expect(parseRateMicro('181.5')).toBe(181_500_000)
    expect(parseRateMicro('0')).toBeNull()
    expect(parseRateMicro('1.1234567')).toBeNull()
  })
})
