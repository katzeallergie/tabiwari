import type { KotDraw } from './kot'
import type { Currency, ForeignCurrency } from './money'

export type PayMethod = 'card' | 'cash' | 'wallet'

export interface Trip {
  id: string
  name: string
}

export interface Member {
  id: string
  name: string
  sortOrder: number
}

/** 外貨ウォレット（Revolut / Wise など、名称は任意）。特定のサービスには依存しない。 */
export interface Wallet {
  id: string
  name: string
  sortOrder: number
}

export interface Expense {
  id: string
  payerId: string
  /** 現地の暦日 YYYY-MM-DD */
  date: string
  title: string
  method: PayMethod
  /** method が wallet のときだけ値を持つ */
  walletId: string | null
  currency: Currency
  /** 現地通貨の最小単位の整数 */
  amount: number
  /** 確定日本円額。外貨のカード払い＝請求額、外貨ウォレット払い＝決済時に自動両替された実際の円負担額 */
  confirmedJpy: number | null
  /** メンバーID → 負担割合(%)。合計100 */
  shares: Record<string, number>
  version: number
  createdAt: string
  updatedAt: string
}

/** POST /api/expenses のレスポンス。kot は新規登録のときだけ付く（抽選に失敗した場合は無い） */
export type CreatedExpense = Expense & { kot?: KotDraw }

export interface Exchange {
  id: string
  ownerId: string
  date: string
  jpyPaid: number
  foreignAmount: number
  currency: ForeignCurrency
  /** 外貨の取得先。null は現金（既存データはすべて現金として扱う） */
  sourceWalletId: string | null
  memo: string
  version: number
  createdAt: string
  updatedAt: string
}

export interface RateSetting {
  currency: ForeignCurrency
  /** 円 / 外貨1単位 × 1,000,000 */
  rateMicro: number
}

export interface AppState {
  trip: Trip
  members: Member[]
  wallets: Wallet[]
  expenses: Expense[]
  exchanges: Exchange[]
  rates: RateSetting[]
}
