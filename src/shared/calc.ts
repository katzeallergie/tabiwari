import { mulDivRound, type Currency, type ForeignCurrency } from './money'
import type { AppState, Exchange, Expense, Member } from './types'

/**
 * 円換算の状態
 * - confirmed: 日本円の支出、または確定済みのカード請求額
 * - cash: 現金・外貨ウォレット（事前の両替の加重平均レートで換算）
 * - provisional: カード請求額が未確定で、暫定レートで換算
 * - pending: 換算待ち（レート・両替履歴がない）
 */
export type ConvStatus = 'confirmed' | 'cash' | 'provisional' | 'pending'

export const STATUS_LABEL: Record<ConvStatus, string> = {
  confirmed: '確定',
  cash: '両替レート',
  provisional: '暫定',
  pending: '換算待ち',
}

export interface Conversion {
  status: ConvStatus
  jpy: number | null
}

/** 負担額の端数処理: 切り捨てた残りをメンバーの固定順（sortOrder昇順）に1円ずつ配る。合計は必ず total と一致する。 */
export function splitAmount(
  total: number,
  shares: Record<string, number>,
  orderedMemberIds: string[],
): Record<string, number> {
  const out: Record<string, number> = {}
  let used = 0
  for (const id of orderedMemberIds) {
    const pct = shares[id] ?? 0
    const part = Math.floor((total * pct) / 100)
    out[id] = part
    used += part
  }
  let rest = total - used
  for (const id of orderedMemberIds) {
    if (rest <= 0) break
    if ((shares[id] ?? 0) > 0) {
      out[id] += 1
      rest -= 1
    }
  }
  return out
}

export interface ExchangeStat {
  ownerId: string
  currency: ForeignCurrency
  /** 取得先。null は現金 */
  walletId: string | null
  jpyPaid: number
  foreignAmount: number
  count: number
}

/** メンバー別・通貨別・取得先（現金/ウォレットごと）の両替合計。加重平均レート = jpyPaid / foreignAmount（算術平均は使わない）。 */
export function exchangeStats(exchanges: Exchange[]): ExchangeStat[] {
  const map = new Map<string, ExchangeStat>()
  for (const e of exchanges) {
    const walletId = e.sourceWalletId ?? null
    const key = `${e.ownerId}:${e.currency}:${walletId ?? 'cash'}`
    const s = map.get(key) ?? {
      ownerId: e.ownerId,
      currency: e.currency,
      walletId,
      jpyPaid: 0,
      foreignAmount: 0,
      count: 0,
    }
    s.jpyPaid += e.jpyPaid
    s.foreignAmount += e.foreignAmount
    s.count += 1
    map.set(key, s)
  }
  return [...map.values()]
}

export function findStat(stats: ExchangeStat[], ownerId: string, currency: Currency, walletId: string | null = null) {
  return stats.find(
    (s) => s.ownerId === ownerId && s.currency === currency && s.walletId === walletId && s.foreignAmount > 0,
  )
}

export function convertExpense(
  e: Expense,
  stats: ExchangeStat[],
  provisionalRates: Partial<Record<Currency, number>>,
): Conversion {
  if (e.currency === 'JPY') return { status: 'confirmed', jpy: e.amount }
  if (e.method === 'card') {
    if (e.confirmedJpy !== null) return { status: 'confirmed', jpy: e.confirmedJpy }
    const rate = provisionalRates[e.currency]
    if (rate) return { status: 'provisional', jpy: mulDivRound(e.amount, rate, 100 * 1_000_000) }
    return { status: 'pending', jpy: null }
  }
  // 外貨ウォレット払いで実際の円負担額（決済時の自動両替）が入力されていれば、それを優先する
  if (e.method === 'wallet' && e.confirmedJpy !== null) return { status: 'confirmed', jpy: e.confirmedJpy }
  const s = findStat(stats, e.payerId, e.currency, e.method === 'wallet' ? e.walletId : null)
  if (s) return { status: 'cash', jpy: mulDivRound(e.amount, s.jpyPaid, s.foreignAmount) }
  return { status: 'pending', jpy: null }
}

export interface MemberTotals {
  memberId: string
  paid: number
  owed: number
  diff: number
}

export interface Settlement {
  members: MemberTotals[]
  /** 支払う側 → 受け取る側。差額がなければ null */
  transfer: { from: string; to: string; amount: number } | null
  total: number
  count: number
}

export function settle(
  items: { payerId: string; jpy: number; shares: Record<string, number> }[],
  members: Member[],
): Settlement {
  const ordered = [...members].sort((a, b) => a.sortOrder - b.sortOrder)
  const ids = ordered.map((m) => m.id)
  const paid: Record<string, number> = Object.fromEntries(ids.map((i) => [i, 0]))
  const owed: Record<string, number> = Object.fromEntries(ids.map((i) => [i, 0]))
  let total = 0
  for (const it of items) {
    paid[it.payerId] = (paid[it.payerId] ?? 0) + it.jpy
    total += it.jpy
    const parts = splitAmount(it.jpy, it.shares, ids)
    for (const id of ids) owed[id] += parts[id]
  }
  const totals = ids.map((id) => ({ memberId: id, paid: paid[id], owed: owed[id], diff: paid[id] - owed[id] }))
  let transfer: Settlement['transfer'] = null
  const receiver = totals.find((t) => t.diff > 0)
  const payer = totals.find((t) => t.diff < 0)
  if (receiver && payer) transfer = { from: payer.memberId, to: receiver.memberId, amount: receiver.diff }
  return { members: totals, transfer, total, count: items.length }
}

export interface ExpenseView {
  expense: Expense
  conv: Conversion
}

export interface Summary {
  views: ExpenseView[]
  /** 確定済み（日本円・確定カード）＋現金（現時点の両替レート）での精算 */
  firm: Settlement
  /** 上に暫定カード分を加えた精算 */
  withProvisional: Settlement
  counts: Record<ConvStatus, number>
  /** 円換算から除外されている支出（換算待ち）の現地金額合計（通貨別） */
  pendingByCurrency: Partial<Record<Currency, number>>
  /** 最終精算が完了していない（暫定または換算待ちが残る） */
  incomplete: boolean
}

export function summarize(state: AppState): Summary {
  const stats = exchangeStats(state.exchanges)
  const rates: Partial<Record<Currency, number>> = {}
  for (const r of state.rates) rates[r.currency] = r.rateMicro
  const views: ExpenseView[] = state.expenses.map((expense) => ({
    expense,
    conv: convertExpense(expense, stats, rates),
  }))
  const counts: Record<ConvStatus, number> = { confirmed: 0, cash: 0, provisional: 0, pending: 0 }
  const pendingByCurrency: Partial<Record<Currency, number>> = {}
  const firmItems: Parameters<typeof settle>[0] = []
  const provItems: Parameters<typeof settle>[0] = []
  for (const { expense, conv } of views) {
    counts[conv.status] += 1
    if (conv.status === 'pending') {
      pendingByCurrency[expense.currency] = (pendingByCurrency[expense.currency] ?? 0) + expense.amount
      continue
    }
    const item = { payerId: expense.payerId, jpy: conv.jpy as number, shares: expense.shares }
    provItems.push(item)
    if (conv.status !== 'provisional') firmItems.push(item)
  }
  return {
    views,
    firm: settle(firmItems, state.members),
    withProvisional: settle(provItems, state.members),
    counts,
    pendingByCurrency,
    incomplete: counts.provisional + counts.pending > 0,
  }
}

/** 閲覧者視点の精算文言 */
export function settlementMessage(
  s: Settlement,
  viewerId: string,
  nameOf: (id: string) => string,
): { kind: 'receive' | 'pay' | 'none'; amount: number; text: string } {
  const t = s.transfer
  if (!t) return { kind: 'none', amount: 0, text: '精算なし' }
  if (t.to === viewerId) return { kind: 'receive', amount: t.amount, text: `${nameOf(t.from)}から受け取る` }
  if (t.from === viewerId) return { kind: 'pay', amount: t.amount, text: `${nameOf(t.to)}に支払う` }
  return { kind: 'pay', amount: t.amount, text: `${nameOf(t.from)} → ${nameOf(t.to)}` }
}

export type SharePreset = '50:50' | '60:40' | '40:60' | 'first-only' | 'second-only'

export function presetShares(preset: SharePreset, members: Member[]): Record<string, number> {
  const [a, b] = [...members].sort((x, y) => x.sortOrder - y.sortOrder)
  const map: Record<SharePreset, [number, number]> = {
    '50:50': [50, 50],
    '60:40': [60, 40],
    '40:60': [40, 60],
    'first-only': [100, 0],
    'second-only': [0, 100],
  }
  return { [a.id]: map[preset][0], [b.id]: map[preset][1] }
}

export function detectPreset(shares: Record<string, number>, members: Member[]): SharePreset | null {
  const presets: SharePreset[] = ['50:50', '60:40', '40:60', 'first-only', 'second-only']
  for (const p of presets) {
    const ps = presetShares(p, members)
    if (members.every((m) => ps[m.id] === shares[m.id])) return p
  }
  return null
}
