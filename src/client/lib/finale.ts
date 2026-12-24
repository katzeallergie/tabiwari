/**
 * 旅行のフィナーレ（振り返り）の純粋なロジック。画面に依存しない。
 * 集計は shared の buildReport / summarize をそのまま使い、ここでは取り出して整えるだけ（再実装しない）。
 */
import { summarize, type Settlement } from '@shared/calc'
import { isKotId, kotById, type KotCollection } from '@shared/kot'
import type { Currency } from '@shared/money'
import { buildReport, type AreaRow, type CategoryRow } from '@shared/report'
import type { AppState } from '@shared/types'
import { discoveredCount, KOT_TOTAL } from './kotTicket'

// ---------- 表示条件 ----------

/** 旅行の現地タイムゾーンでの日付 YYYY-MM-DD。タイムゾーンが無い・不正なときは端末の日付 */
export function localToday(timezone: string | null | undefined, now: Date = new Date()): string {
  const make = (tz: string | undefined) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = make(timezone || undefined)
  } catch {
    parts = make(undefined)
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

/**
 * フィナーレの入口の状態。
 *  - open: 帰国日（endDate）以降
 *  - before: 帰国日前（入口は出さない／無効表示）
 *  - none: 帰国日が未設定（入口は出さない）
 * 判定だけで、精算や旅行の状態は何も変えない。
 */
export type FinaleEntry = { kind: 'open'; endDate: string } | { kind: 'before'; endDate: string; today: string } | { kind: 'none' }

export function finaleEntry(trip: { endDate?: string | null; timezone?: string | null }, now: Date = new Date()): FinaleEntry {
  const end = trip.endDate
  if (!end || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return { kind: 'none' }
  const today = localToday(trip.timezone, now)
  return today >= end ? { kind: 'open', endDate: end } : { kind: 'before', endDate: end, today }
}

/** 「12月29日」 */
export function monthDay(ymd: string): string {
  const [, m, d] = ymd.split('-').map(Number)
  return `${m}月${d}日`
}

/** 「12/20〜12/29」。開始が無ければ終了日だけ */
export function periodLabel(start: string | null | undefined, end: string | null | undefined): string | null {
  const f = (s: string) => {
    const [, m, d] = s.split('-').map(Number)
    return `${m}/${d}`
  }
  if (start && end) return `${f(start)}〜${f(end)}`
  if (end) return f(end)
  return null
}

// ---------- 集計の整形 ----------

export interface TopExpense {
  id: string
  title: string
  /** 円換算額（暫定は目安） */
  jpy: number
  /** 暫定レートの目安か */
  approx: boolean
  amount: number
  currency: Currency
  date: string
  /** 都市名（共通・移動はその名前。未設定は null） */
  areaName: string | null
  areaFlag: string | null
}

export interface FavoriteKot {
  effectId: string
  name: string
  count: number
}

export interface CreatorCounts {
  /** メンバーごとの登録件数（createdBy で数える） */
  members: { memberId: string; name: string; count: number }[]
  /** 判定できない（createdBy が null、または不明なメンバー）件数。支払者で水増ししない */
  unknown: number
  /** 全件が判定できない */
  allUnknown: boolean
}

export interface PairTransfer {
  fromName: string
  toName: string
  amount: number
}

export interface FinaleSettlement {
  /** 確定分の精算（Home の「精算」と同じ firm）。差額がなければ null */
  transfer: PairTransfer | null
  /** カード暫定を含めた参考の精算（確定とは別枠）。暫定が無い・確定と同じなら null */
  provisional: PairTransfer | null
  provisionalCount: number
  pendingCount: number
  /** 未確定が残っている */
  incomplete: boolean
}

export interface FinaleData {
  /** 登録件数（未確定を含む全件） */
  count: number
  /** 確定分の総額 */
  total: number
  /** 訪問都市数: 支出に登録された「都市」の種類数（共通・移動と未分類は数えない） */
  cityCount: number
  categories: CategoryRow[]
  cities: AreaRow[]
  /** 都市を支出の日付順（最初に登録された順）に並べた名前。路線図用 */
  route: { name: string; flag: string | null }[]
  /** 都市・用途が未設定のものしか無い */
  onlyUnclassifiedCities: boolean
  onlyUnclassifiedCategories: boolean
  top: TopExpense | null
  creators: CreatorCounts
  settlement: FinaleSettlement
}

export function pickFavoriteKot(collection: KotCollection | null): FavoriteKot | null {
  const found = (collection?.found ?? []).filter((f) => isKotId(f.effectId) && f.count > 0)
  if (found.length === 0) return null
  const best = [...found].sort((a, b) => b.count - a.count || a.firstAt.localeCompare(b.firstAt) || a.effectId.localeCompare(b.effectId))[0]
  return { effectId: best.effectId, name: kotById(best.effectId)?.name ?? best.effectId, count: best.count }
}

export function kotProgress(collection: KotCollection | null): { found: number; total: number } {
  return { found: discoveredCount(collection?.found ?? []), total: KOT_TOTAL }
}

const pair = (s: Settlement, nameOf: (id: string) => string): PairTransfer | null =>
  s.transfer ? { fromName: nameOf(s.transfer.from), toName: nameOf(s.transfer.to), amount: s.transfer.amount } : null

export function buildFinale(state: AppState): FinaleData {
  const report = buildReport(state, {
    tripPeriod: state.trip.startDate ? { start: state.trip.startDate, end: state.trip.endDate ?? null } : undefined,
  })
  const summary = summarize(state)
  const nameOf = (id: string) => state.members.find((m) => m.id === id)?.name ?? '?'
  const areaById = new Map(state.areas.map((a) => [a.id, a]))

  // 訪問都市数・路線図（支出に登録された都市。日付→登録順で最初に出た順）
  const ordered = [...state.expenses].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
  const seen = new Set<string>()
  const route: FinaleData['route'] = []
  for (const e of ordered) {
    const a = e.areaId ? areaById.get(e.areaId) : undefined
    if (!a || a.kind !== 'city' || seen.has(a.id)) continue
    seen.add(a.id)
    const parent = a.parentId ? areaById.get(a.parentId) : undefined
    route.push({ name: a.name, flag: parent?.flag ?? a.flag ?? null })
  }

  // 最も高額な支出（円換算できるものだけ。同額は日付の早い方）
  let top: TopExpense | null = null
  for (const it of report.items) {
    if (it.jpy === null) continue
    const better = !top || it.jpy > top.jpy || (it.jpy === top.jpy && it.expense.date < top.date)
    if (!better) continue
    const a = it.expense.areaId ? areaById.get(it.expense.areaId) : undefined
    top = {
      id: it.expense.id,
      title: it.expense.title,
      jpy: it.jpy,
      approx: it.status === 'provisional',
      amount: it.expense.amount,
      currency: it.expense.currency,
      date: it.expense.date,
      areaName: a?.name ?? null,
      areaFlag: a ? (a.kind === 'city' && a.parentId ? (areaById.get(a.parentId)?.flag ?? null) : a.flag) : null,
    }
  }

  // ふたりの登録件数（createdBy だけで数える。null は「記録なし」）
  const sortedMembers = [...state.members].sort((a, b) => a.sortOrder - b.sortOrder)
  const memberIds = new Set(sortedMembers.map((m) => m.id))
  const byMember = new Map(sortedMembers.map((m) => [m.id, 0]))
  let unknown = 0
  for (const e of state.expenses) {
    if (e.createdBy && memberIds.has(e.createdBy)) byMember.set(e.createdBy, (byMember.get(e.createdBy) ?? 0) + 1)
    else unknown += 1
  }

  const provisionalDiffers =
    summary.counts.provisional > 0 && JSON.stringify(summary.withProvisional.transfer) !== JSON.stringify(summary.firm.transfer)

  return {
    count: state.expenses.length,
    total: report.summary.total,
    cityCount: seen.size,
    categories: report.byCategory,
    cities: report.byCity,
    route,
    onlyUnclassifiedCities: report.byCity.length > 0 && report.byCity.every((r) => r.kind === 'none'),
    onlyUnclassifiedCategories: report.byCategory.length > 0 && report.byCategory.every((r) => r.categoryId === null),
    top,
    creators: {
      members: sortedMembers.map((m) => ({ memberId: m.id, name: m.name, count: byMember.get(m.id) ?? 0 })),
      unknown,
      allUnknown: state.expenses.length > 0 && unknown === state.expenses.length,
    },
    settlement: {
      transfer: pair(summary.firm, nameOf),
      provisional: provisionalDiffers ? pair(summary.withProvisional, nameOf) : null,
      provisionalCount: summary.counts.provisional,
      pendingCount: summary.counts.pending,
      incomplete: summary.incomplete,
    },
  }
}
