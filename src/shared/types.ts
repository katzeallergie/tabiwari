import type { Currency, ForeignCurrency } from './money'

export type PayMethod = 'card' | 'cash'

export interface Trip {
  id: string
  name: string
}

export interface Member {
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
  currency: Currency
  /** 現地通貨の最小単位の整数 */
  amount: number
  /** カード請求の確定日本円額（カード・外貨のみ） */
  confirmedJpy: number | null
  /** メンバーID → 負担割合(%)。合計100 */
  shares: Record<string, number>
  version: number
  createdAt: string
  updatedAt: string
}

export interface Exchange {
  id: string
  ownerId: string
  date: string
  jpyPaid: number
  foreignAmount: number
  currency: ForeignCurrency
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
  expenses: Expense[]
  exchanges: Exchange[]
  rates: RateSetting[]
}
