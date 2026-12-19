/**
 * 未確定の路線・完了の判定・旅のレシートの集計。
 * 精算の金額・方向は calc.ts（summarize / settle）の結果だけを使い、ここでは再計算しない。
 */
import type { ConvStatus, ExpenseView, MemberTotals } from './calc'

/** 未確定の残数 = 暫定（請求待ち）+ 換算待ち */
export function remainingCount(counts: Record<ConvStatus, number>): number {
  return counts.provisional + counts.pending
}

export interface RouteProgress {
  /** 円換算が必要な支出（外貨）の件数 */
  total: number
  /** そのうち暫定・換算待ちの件数 */
  remaining: number
  /** 確認済みの割合 0〜1。外貨の支出がなければ 1 */
  ratio: number
}

/** 「確認済み割合」= 外貨の支出のうち、暫定でも換算待ちでもないものの割合 */
export function routeProgress(views: readonly ExpenseView[]): RouteProgress {
  let total = 0
  let remaining = 0
  for (const { expense, conv } of views) {
    if (expense.currency === 'JPY') continue
    total += 1
    if (conv.status === 'provisional' || conv.status === 'pending') remaining += 1
  }
  return { total, remaining, ratio: total === 0 ? 1 : (total - remaining) / total }
}

export interface CompletionInput {
  /** 直前に取得できた残数。初回表示では null */
  prevRemaining: number | null
  nextRemaining: number
  /** 自分の確定入力・両替の登録などが引き金か（削除・相手端末の更新・再取得は false） */
  ownAction: boolean
  /** 最新の集計取得が成功したか */
  fetchOk: boolean
  expenseCount: number
}

/** 「すべて確定しました」の演出を出す条件。残数が正からゼロになった自分の操作で、集計取得が成功し、支出があるときだけ */
export function shouldCelebrateCompletion(i: CompletionInput): boolean {
  return i.prevRemaining !== null && i.prevRemaining > 0 && i.nextRemaining === 0 && i.ownAction && i.fetchOk && i.expenseCount > 0
}

export interface MethodTotal {
  key: string
  label: string
  jpy: number
  count: number
}

/**
 * 支払い方法別の円集計。円換算できている支出だけを数える（換算待ちは含めない）。
 * includeProvisional が false なら暫定（請求待ち）も含めず、Home の「精算」（確定分）と合計が一致する。
 */
export function methodBreakdown(
  views: readonly ExpenseView[],
  wallets: readonly { id: string; name: string }[],
  includeProvisional = false,
): MethodTotal[] {
  const map = new Map<string, MethodTotal>()
  const add = (key: string, label: string, jpy: number) => {
    const cur = map.get(key) ?? { key, label, jpy: 0, count: 0 }
    cur.jpy += jpy
    cur.count += 1
    map.set(key, cur)
  }
  for (const { expense: e, conv } of views) {
    if (conv.jpy === null || conv.status === 'pending') continue
    if (conv.status === 'provisional' && !includeProvisional) continue
    if (e.method === 'card') add('card', 'カード', conv.jpy)
    else if (e.method === 'cash') add('cash', '現金', conv.jpy)
    else add(`wallet:${e.walletId ?? ''}`, wallets.find((w) => w.id === e.walletId)?.name ?? 'ウォレット', conv.jpy)
  }
  const order = ['card', 'cash', ...wallets.map((w) => `wallet:${w.id}`)]
  return [...map.values()].sort((a, b) => {
    const ia = order.indexOf(a.key)
    const ib = order.indexOf(b.key)
    return (ia < 0 ? order.length : ia) - (ib < 0 ? order.length : ib)
  })
}

export interface ReceiptBar {
  memberId: string
  paid: number
  owed: number
  /** 棒の長さ（0〜1）。paid と owed の最大値を 1 として揃える */
  paidRatio: number
  owedRatio: number
}

/** 各人の「支払った額」から「負担額」へ補間するバーの長さ。数字自体は最終値をそのまま表示する */
export function receiptBars(members: readonly MemberTotals[]): ReceiptBar[] {
  const max = Math.max(1, ...members.flatMap((m) => [m.paid, m.owed]))
  return members.map((m) => ({
    memberId: m.memberId,
    paid: m.paid,
    owed: m.owed,
    paidRatio: m.paid / max,
    owedRatio: m.owed / max,
  }))
}
