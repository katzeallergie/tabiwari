/**
 * レポート画面の表示状態（表示対象・絞り込み・エリア別の粒度）。純粋ロジックと sessionStorage への薄い読み書き。
 * 編集画面へ移って戻ったときに絞り込みを維持するため、タブのセッション中は保持する。
 */
import { UNCLASSIFIED, type ReportFilter, type ReportViewpoint } from '@shared/report'
import type { Area, Category, Member, PayMethod, Tag } from '@shared/types'
import { formatDay } from './utils'

export type AreaMode = 'country' | 'city'

export interface ReportView {
  viewpoint: ReportViewpoint
  filter: ReportFilter
  areaMode: AreaMode
}

export const EMPTY_VIEW: ReportView = { viewpoint: 'both', filter: {}, areaMode: 'country' }

/** 絞り込みのうち配列で持つ条件 */
export type ListKey = 'countryIds' | 'cityIds' | 'categoryIds' | 'tagIds' | 'payerIds' | 'methods'

/** 値の出し入れ（OR 条件の複数選択）。元の配列は変えない。空になったら条件ごと外す */
export function toggleValue(filter: ReportFilter, key: ListKey, value: string): ReportFilter {
  const cur = (filter[key] ?? []) as string[]
  const next = cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value]
  const copy: ReportFilter = { ...filter }
  if (next.length === 0) delete copy[key]
  else (copy as Record<string, unknown>)[key] = next
  return copy
}

/** 日付を1日だけに絞る。すでに同じ1日なら解除 */
export function toggleDay(filter: ReportFilter, date: string): ReportFilter {
  if (filter.dateFrom === date && filter.dateTo === date) return { ...filter, dateFrom: null, dateTo: null }
  return { ...filter, dateFrom: date, dateTo: date }
}

export interface FilterChip {
  /** 一意なキー */
  id: string
  label: string
  /** 解除したあとの絞り込み */
  remove: (f: ReportFilter) => ReportFilter
}

export interface ChipContext {
  areas: readonly Area[]
  categories: readonly Category[]
  tags: readonly Tag[]
  members: readonly Member[]
  walletLabel?: (m: PayMethod) => string
}

const METHOD_LABEL: Record<PayMethod, string> = { card: 'カード', cash: '現金', wallet: 'ウォレット' }

/** 選択中の条件をチップ用に並べる（条件の種類順） */
export function filterChips(f: ReportFilter, ctx: ChipContext): FilterChip[] {
  const chips: FilterChip[] = []
  const area = (id: string) => ctx.areas.find((a) => a.id === id)
  const list = (key: ListKey, label: (id: string) => string) => {
    for (const id of (f[key] ?? []) as string[]) chips.push({ id: `${key}:${id}`, label: label(id), remove: (x) => toggleValue(x, key, id) })
  }
  list('countryIds', (id) => (id === UNCLASSIFIED ? 'エリア未分類' : `${area(id)?.flag ?? ''}${area(id)?.name ?? '不明'}`.trim()))
  list('cityIds', (id) => (id === UNCLASSIFIED ? '都市未分類' : (area(id)?.name ?? '不明')))
  list('categoryIds', (id) => {
    if (id === UNCLASSIFIED) return 'カテゴリ未分類'
    const c = ctx.categories.find((x) => x.id === id)
    return c ? `${c.emoji ?? ''}${c.name}`.trim() : '不明'
  })
  list('tagIds', (id) => {
    if (id === UNCLASSIFIED) return 'タグなし'
    const t = ctx.tags.find((x) => x.id === id)
    return t ? `#${t.name}` : '不明'
  })
  if (f.dateFrom || f.dateTo) {
    const a = f.dateFrom ? formatDay(f.dateFrom) : ''
    const b = f.dateTo ? formatDay(f.dateTo) : ''
    chips.push({
      id: 'date',
      label: f.dateFrom && f.dateFrom === f.dateTo ? a : `${a}〜${b}`,
      remove: (x) => ({ ...x, dateFrom: null, dateTo: null }),
    })
  }
  list('payerIds', (id) => `${ctx.members.find((m) => m.id === id)?.name ?? '不明'}が支払い`)
  list('methods', (id) => METHOD_LABEL[id as PayMethod] ?? id)
  return chips
}

const strs = (v: unknown): string[] | undefined => {
  if (!Array.isArray(v)) return undefined
  const a = v.filter((x): x is string => typeof x === 'string')
  return a.length ? a : undefined
}

/** 保存値を検証して復元する。壊れていたら初期状態 */
export function parseView(raw: string | null): ReportView {
  if (!raw) return EMPTY_VIEW
  try {
    const o = JSON.parse(raw) as Record<string, unknown>
    const f = (o.filter ?? {}) as Record<string, unknown>
    const filter: ReportFilter = {}
    for (const k of ['countryIds', 'cityIds', 'categoryIds', 'tagIds', 'payerIds'] as const) {
      const v = strs(f[k])
      if (v) filter[k] = v
    }
    const methods = strs(f.methods)?.filter((m): m is PayMethod => m === 'card' || m === 'cash' || m === 'wallet')
    if (methods?.length) filter.methods = methods
    if (typeof f.dateFrom === 'string') filter.dateFrom = f.dateFrom
    if (typeof f.dateTo === 'string') filter.dateTo = f.dateTo
    return {
      viewpoint: typeof o.viewpoint === 'string' ? o.viewpoint : 'both',
      filter,
      areaMode: o.areaMode === 'city' ? 'city' : 'country',
    }
  } catch {
    return EMPTY_VIEW
  }
}

const VIEW_KEY = 'tabiwari.reportView'

export function loadView(): ReportView {
  try {
    return parseView(sessionStorage.getItem(VIEW_KEY))
  } catch {
    return EMPTY_VIEW
  }
}

export function saveView(v: ReportView): void {
  try {
    sessionStorage.setItem(VIEW_KEY, JSON.stringify(v))
  } catch {
    /* 保存できなくても画面は使える */
  }
}

/* ---- 編集画面から戻る先 ---- */
const RETURN_KEY = 'tabiwari.returnTo'
const RETURN_TTL_MS = 30 * 60_000

/** 支出の編集に進む前に、保存・削除後に戻る先を覚える */
export function setReturnTo(path: string): void {
  try {
    sessionStorage.setItem(RETURN_KEY, JSON.stringify({ path, at: Date.now() }))
  } catch {
    /* 無視 */
  }
}

export function clearReturnTo(): void {
  try {
    sessionStorage.removeItem(RETURN_KEY)
  } catch {
    /* 無視 */
  }
}

/** 覚えた戻る先を消さずに読む（戻るリンク用）。期限切れ・なしは null */
export function peekReturnTo(now = Date.now()): string | null {
  try {
    const raw = sessionStorage.getItem(RETURN_KEY)
    if (!raw) return null
    const o = JSON.parse(raw) as { path?: unknown; at?: unknown }
    return typeof o.path === 'string' && typeof o.at === 'number' && now - o.at <= RETURN_TTL_MS ? o.path : null
  } catch {
    return null
  }
}

/** 覚えた戻る先を取り出して消す。期限切れ・なしは null */
export function takeReturnTo(now = Date.now()): string | null {
  try {
    const raw = sessionStorage.getItem(RETURN_KEY)
    sessionStorage.removeItem(RETURN_KEY)
    if (!raw) return null
    const o = JSON.parse(raw) as { path?: unknown; at?: unknown }
    if (typeof o.path !== 'string' || typeof o.at !== 'number' || now - o.at > RETURN_TTL_MS) return null
    return o.path
  } catch {
    return null
  }
}

/** 「対象の支出」リストの先頭表示件数と追加分 */
export const LIST_PAGE = 30
