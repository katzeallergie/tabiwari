import type { KotDraw } from './kot'
import type { Currency, ForeignCurrency } from './money'

export type PayMethod = 'card' | 'cash' | 'wallet'

export interface Trip {
  id: string
  name: string
  /** 旅行の期間（YYYY-MM-DD）と現地タイムゾーン（IANA）。未設定は null */
  startDate?: string | null
  endDate?: string | null
  timezone?: string | null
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
  /** エリア（都市または共通・移動）。null は未分類 */
  areaId: string | null
  /** カテゴリ。null は未分類（既存の支出） */
  categoryId: string | null
  /** 自由タグ（重複なし） */
  tagIds: string[]
  /** 登録した端末の所有者メンバー。不明（未登録端末・既存の支出）は null */
  createdBy?: string | null
  version: number
  createdAt: string
  updatedAt: string
}

/** POST /api/expenses のレスポンス。kot は新規登録のときだけ付く（抽選に失敗した場合は無い） */
export type CreatedExpense = Expense & {
  kot?: KotDraw & { message?: { id: string; text: string } }
  /** このリクエストで新しく達成したマイルストーン（無ければ省略） */
  milestones?: { key: string; text: string }[]
}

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

export type AreaKind = 'country' | 'city' | 'common'

/** エリア。国(country)→都市(city)の階層と、都市に属さない共通・移動(common)。物理削除せずアーカイブする */
export interface Area {
  id: string
  kind: AreaKind
  /** city のときだけ国のID */
  parentId: string | null
  name: string
  /** 国旗などの絵文字（country / common） */
  flag: string | null
  /** 補足文（選択UI・管理UIに小さく表示） */
  note: string | null
  sortOrder: number
  archivedAt: string | null
}

export interface Category {
  id: string
  name: string
  emoji: string | null
  /** #rrggbb。未指定で作ると自動割り当て */
  color: string
  sortOrder: number
  archivedAt: string | null
}

export interface Tag {
  id: string
  name: string
  emoji: string | null
  sortOrder: number
  archivedAt: string | null
  /** 最後に支出へ付けた日時（最近使った順の表示用） */
  lastUsedAt: string | null
}

export interface AppState {
  trip: Trip
  members: Member[]
  wallets: Wallet[]
  expenses: Expense[]
  exchanges: Exchange[]
  rates: RateSetting[]
  areas: Area[]
  categories: Category[]
  tags: Tag[]
}
