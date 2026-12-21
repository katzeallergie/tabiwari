/**
 * レポート（分類別の集計）。純粋関数。
 *
 * 順序（厳守）: 旅行全体を calc.ts の summarize で円換算 → 支出ごとの円換算額・各人の負担額 → 絞り込み → 分類ごとの集計。
 * 現金は両替履歴の加重平均レートで換算するため、絞り込み後に再計算してはいけない。換算は calc.ts を共用し、ここでは複製しない。
 *
 * 未確定の扱いはホーム（calc.ts の firm / withProvisional）と同じ:
 *  - 確定（confirmed）・両替レート（cash）… 集計の対象（total / 各分類）
 *  - 暫定（provisional）・換算待ち（pending）… 別枠（unsettled）。確定と混ぜない
 * 精算差額（誰が誰にいくら）は出さない。
 */
import { splitAmount, summarize, type ConvStatus } from './calc'
import type { Currency } from './money'
import type { AppState, Area, Category, Expense, PayMethod, Tag } from './types'

/** 絞り込み・集計で「未分類（エリア/カテゴリ）」「タグなし」を表すキー */
export const UNCLASSIFIED = '__none__'

/** 表示対象: 'both'=ふたりの合計 / メンバーID=そのメンバーの負担額 */
export type ReportViewpoint = 'both' | string

/**
 * 絞り込み条件。省略または空配列＝その条件では絞らない。
 * 同一条件内の複数値は OR、条件間は AND。同じ支出は必ず1回だけ数える。
 *  - countryIds: 国ID。共通・移動のIDと UNCLASSIFIED（エリア未設定）も指定できる
 *  - cityIds: 都市ID。共通・移動のIDと UNCLASSIFIED も指定できる
 *  - categoryIds: カテゴリID。UNCLASSIFIED（未分類）も可
 *  - tagIds: タグID（いずれかのタグが付いている）。UNCLASSIFIED（タグなし）も可
 *  - dateFrom / dateTo: YYYY-MM-DD（両端を含む）
 */
export interface ReportFilter {
  countryIds?: string[]
  cityIds?: string[]
  categoryIds?: string[]
  tagIds?: string[]
  dateFrom?: string | null
  dateTo?: string | null
  payerIds?: string[]
  methods?: PayMethod[]
}

export interface ReportOptions {
  viewpoint?: ReportViewpoint
  filter?: ReportFilter
  /** 旅行期間（取れる場合）。1日平均の基準になる。end が無ければ today まで */
  tripPeriod?: { start: string; end?: string | null }
  /** 今日の日付 YYYY-MM-DD（tripPeriod.end が無いときの終端） */
  today?: string
}

/** 絞り込み前に確定した支出ごとの値（円換算・各人の負担額）。絞り込んでも変わらない */
export interface ReportItem {
  expense: Expense
  status: ConvStatus
  /** 円換算額。換算待ちは null */
  jpy: number | null
  /** メンバーID → 負担額（円。splitAmount の端数処理済み）。換算待ちは全員 0 */
  parts: Record<string, number>
  /** 表示対象に応じた金額（both=jpy、メンバー=そのメンバーの負担額）。換算待ちは 0 */
  amount: number
}

export interface BreakdownRow {
  count: number
  amount: number
  /** 構成比 0〜1（表示対象の総額に対する割合。総額0なら0） */
  share: number
  /** 対象の支出ID（日付昇順・作成順） */
  expenseIds: string[]
}

export interface CategoryRow extends BreakdownRow {
  /** null は未分類 */
  categoryId: string | null
  name: string
  emoji: string | null
  /** 未分類は null（UI 側でグレーなど） */
  color: string | null
  archived: boolean
}

export interface AreaRow extends BreakdownRow {
  /** 国ID / 都市ID / 共通・移動のID / UNCLASSIFIED */
  key: string
  kind: 'country' | 'city' | 'common' | 'none'
  name: string
  flag: string | null
  archived: boolean
  /** 都市の行のみ: 所属する国のID・名称・国旗 */
  countryId: string | null
  countryName: string | null
  countryFlag: string | null
}

export interface CountryRow extends AreaRow {
  /** 国の都市内訳（金額降順）。共通・未分類は空 */
  cities: AreaRow[]
}

export interface DayRow extends BreakdownRow {
  date: string
}

export interface TagRow extends BreakdownRow {
  tagId: string
  name: string
  emoji: string | null
  archived: boolean
}

export interface AverageBasis {
  /** trip=旅行期間 / expenses=支出の最小日〜最大日（旅行期間が取れないときの代替） / none=支出なし */
  kind: 'trip' | 'expenses' | 'none'
  startDate: string | null
  endDate: string | null
  /** 日付で絞っている場合はその範囲との共通部分の暦日数 */
  days: number
}

export interface ReportSummary {
  /** 確定分（confirmed + cash）の総額。ふたりの合計 */
  total: number
  /** メンバーID → その人の負担額（確定分）。合計は total と一致 */
  byMember: Record<string, number>
  /** 表示対象に応じた総額（both なら total、メンバーならその人の負担額）。各内訳の合計と一致する */
  shown: number
  /** 確定分の件数 */
  count: number
  /** 絞り込み後の全件数（確定＋未確定） */
  allCount: number
  /** shown / days（円未満四捨五入）。days が 0 なら 0 */
  perDay: number
  basis: AverageBasis
}

/** 未確定の別枠（確定分と混ぜない） */
export interface Unsettled {
  /** 暫定（カード請求額が未確定。暫定レートで換算） */
  provisional: { count: number; total: number; byMember: Record<string, number>; shown: number; expenseIds: string[] }
  /** 換算待ち（レート・両替履歴がない。円金額なし） */
  pending: { count: number; byCurrency: Partial<Record<Currency, number>>; expenseIds: string[] }
  /** 未確定（暫定または換算待ち）が1件でもある */
  incomplete: boolean
}

export interface ClassificationStatus {
  /** 旅行全体の支出件数（絞り込みの影響を受けない） */
  total: number
  areaClassified: number
  categoryClassified: number
}

export interface Report {
  viewpoint: ReportViewpoint
  summary: ReportSummary
  unsettled: Unsettled
  /** 金額降順。未分類を含む（件数があるものだけ） */
  byCategory: CategoryRow[]
  /** 国別（共通・移動・未分類を含む）。各国に都市内訳 */
  byCountry: CountryRow[]
  /** 都市別（共通・移動・未分類を含む）のフラットな一覧。金額降順 */
  byCity: AreaRow[]
  /** 日別。旅行全体の最小日〜最大日を支出のない日も含めて昇順に並べる */
  byDay: DayRow[]
  /** タグ別（金額降順）。1つの支出が複数タグに入るため、合計は総額と一致しない（円グラフ・合算は禁止） */
  byTag: TagRow[]
  /** タグが1つも付いていない支出 */
  untagged: BreakdownRow
  /** 絞り込み後の支出（確定・暫定・換算待ちすべて）。日付降順 */
  items: ReportItem[]
  /** 旅行全体の分類状況（絞り込みの影響を受けない。タグは含めない） */
  classification: ClassificationStatus
}

const ymdMs = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}
const DAY_MS = 86_400_000
const dayCount = (from: string, to: string) => Math.round((ymdMs(to) - ymdMs(from)) / DAY_MS) + 1
const addDays = (s: string, n: number) => new Date(ymdMs(s) + n * DAY_MS).toISOString().slice(0, 10)

/** 絞り込み条件が1つでも有効か */
export function isFilterActive(f: ReportFilter | undefined): boolean {
  if (!f) return false
  return (
    !!f.countryIds?.length ||
    !!f.cityIds?.length ||
    !!f.categoryIds?.length ||
    !!f.tagIds?.length ||
    !!f.dateFrom ||
    !!f.dateTo ||
    !!f.payerIds?.length ||
    !!f.methods?.length
  )
}

/** 旅行全体の分類状況（エリア・カテゴリ。タグは含めない） */
export function classificationStatus(expenses: readonly Pick<Expense, 'areaId' | 'categoryId'>[]): ClassificationStatus {
  let areaClassified = 0
  let categoryClassified = 0
  for (const e of expenses) {
    if (e.areaId) areaClassified += 1
    if (e.categoryId) categoryClassified += 1
  }
  return { total: expenses.length, areaClassified, categoryClassified }
}

/** 支出が属する国・都市のキー。エリア未設定や存在しないIDは UNCLASSIFIED */
function areaKeys(e: Expense, areaById: Map<string, Area>): { country: string; city: string } {
  const a = e.areaId ? areaById.get(e.areaId) : undefined
  if (!a) return { country: UNCLASSIFIED, city: UNCLASSIFIED }
  if (a.kind === 'common') return { country: a.id, city: a.id }
  if (a.kind === 'city') return { country: a.parentId && areaById.has(a.parentId) ? a.parentId : UNCLASSIFIED, city: a.id }
  return { country: a.id, city: UNCLASSIFIED } // country は支出に付けられない想定。付いていたら国だけ
}

const anyOf = (wanted: string[] | undefined, has: string[]) => !wanted?.length || wanted.some((w) => has.includes(w))

/** 絞り込み。同一条件内 OR・条件間 AND。タグの JOIN はせず支出単位で判定するので二重計上しない */
export function matchesFilter(e: Expense, f: ReportFilter, areaById: Map<string, Area>, validTagIds?: Set<string>): boolean {
  if (f.dateFrom && e.date < f.dateFrom) return false
  if (f.dateTo && e.date > f.dateTo) return false
  if (f.payerIds?.length && !f.payerIds.includes(e.payerId)) return false
  if (f.methods?.length && !f.methods.includes(e.method)) return false
  const k = areaKeys(e, areaById)
  if (!anyOf(f.countryIds, [k.country])) return false
  if (!anyOf(f.cityIds, [k.city])) return false
  if (!anyOf(f.categoryIds, [e.categoryId ?? UNCLASSIFIED])) return false
  const tags = validTagIds ? e.tagIds.filter((t) => validTagIds.has(t)) : e.tagIds
  if (!anyOf(f.tagIds, tags.length > 0 ? tags : [UNCLASSIFIED])) return false
  return true
}

function sortedIds(items: ReportItem[]): string[] {
  return [...items]
    .sort((a, b) => a.expense.date.localeCompare(b.expense.date) || a.expense.createdAt.localeCompare(b.expense.createdAt) || a.expense.id.localeCompare(b.expense.id))
    .map((i) => i.expense.id)
}

function row(items: ReportItem[], total: number): BreakdownRow {
  const amount = items.reduce((s, i) => s + i.amount, 0)
  return { count: items.length, amount, share: total > 0 ? amount / total : 0, expenseIds: sortedIds(items) }
}

function group<T, K>(items: T[], keyOf: (i: T) => K): Map<K, T[]> {
  const m = new Map<K, T[]>()
  for (const i of items) {
    const k = keyOf(i)
    const arr = m.get(k)
    if (arr) arr.push(i)
    else m.set(k, [i])
  }
  return m
}

export function buildReport(state: AppState, opts: ReportOptions = {}): Report {
  const viewpoint = opts.viewpoint ?? 'both'
  const filter = opts.filter ?? {}
  const orderedIds = [...state.members].sort((a, b) => a.sortOrder - b.sortOrder).map((m) => m.id)
  const areaById = new Map(state.areas.map((a) => [a.id, a]))
  const categoryById = new Map<string, Category>(state.categories.map((c) => [c.id, c]))
  const tagById = new Map<string, Tag>(state.tags.map((t) => [t.id, t]))
  const validTagIds = new Set(tagById.keys())

  // 1〜3. 旅行全体を既存ロジックで円換算し、支出ごとの負担額を確定させる（絞り込みの前）
  const { views } = summarize(state)
  const all: ReportItem[] = views.map(({ expense, conv }) => {
    const parts: Record<string, number> = Object.fromEntries(orderedIds.map((id) => [id, 0]))
    if (conv.jpy !== null) Object.assign(parts, splitAmount(conv.jpy, expense.shares, orderedIds))
    const amount = conv.jpy === null ? 0 : viewpoint === 'both' ? conv.jpy : (parts[viewpoint] ?? 0)
    return { expense, status: conv.status, jpy: conv.jpy, parts, amount }
  })

  // 4. 絞り込み
  const items = all.filter((i) => matchesFilter(i.expense, filter, areaById, validTagIds))
  const firm = items.filter((i) => i.status === 'confirmed' || i.status === 'cash')
  const prov = items.filter((i) => i.status === 'provisional')
  const pend = items.filter((i) => i.status === 'pending')

  // 5. 集計（確定分のみ）
  const total = firm.reduce((s, i) => s + (i.jpy as number), 0)
  const byMember: Record<string, number> = Object.fromEntries(orderedIds.map((id) => [id, 0]))
  for (const i of firm) for (const id of orderedIds) byMember[id] += i.parts[id]
  const shown = firm.reduce((s, i) => s + i.amount, 0)

  // 1日平均の基準
  const dates = state.expenses.map((e) => e.date).sort()
  let basis: AverageBasis
  if (opts.tripPeriod) {
    const start = opts.tripPeriod.start
    let end = opts.tripPeriod.end ?? opts.today ?? dates[dates.length - 1] ?? start
    if (end < start) end = start
    basis = { kind: 'trip', startDate: start, endDate: end, days: dayCount(start, end) }
  } else if (dates.length > 0) {
    basis = { kind: 'expenses', startDate: dates[0], endDate: dates[dates.length - 1], days: dayCount(dates[0], dates[dates.length - 1]) }
  } else {
    basis = { kind: 'none', startDate: null, endDate: null, days: 0 }
  }
  if (basis.startDate && basis.endDate && (filter.dateFrom || filter.dateTo)) {
    const s = filter.dateFrom && filter.dateFrom > basis.startDate ? filter.dateFrom : basis.startDate
    const e = filter.dateTo && filter.dateTo < basis.endDate ? filter.dateTo : basis.endDate
    basis = { ...basis, startDate: s, endDate: e, days: e < s ? 0 : dayCount(s, e) }
  }
  const perDay = basis.days > 0 ? Math.round(shown / basis.days) : 0

  const summary: ReportSummary = { total, byMember, shown, count: firm.length, allCount: items.length, perDay, basis }

  const provByMember: Record<string, number> = Object.fromEntries(orderedIds.map((id) => [id, 0]))
  for (const i of prov) for (const id of orderedIds) provByMember[id] += i.parts[id]
  const pendingByCurrency: Partial<Record<Currency, number>> = {}
  for (const i of pend) pendingByCurrency[i.expense.currency] = (pendingByCurrency[i.expense.currency] ?? 0) + i.expense.amount
  const unsettled: Unsettled = {
    provisional: {
      count: prov.length,
      total: prov.reduce((s, i) => s + (i.jpy as number), 0),
      byMember: provByMember,
      shown: prov.reduce((s, i) => s + i.amount, 0),
      expenseIds: sortedIds(prov),
    },
    pending: { count: pend.length, byCurrency: pendingByCurrency, expenseIds: sortedIds(pend) },
    incomplete: prov.length + pend.length > 0,
  }

  const byAmount = <T extends { amount: number; count: number }>(a: T, b: T) => b.amount - a.amount || b.count - a.count

  // カテゴリ別（未分類含む）
  const byCategory: CategoryRow[] = [...group(firm, (i) => (i.expense.categoryId && categoryById.has(i.expense.categoryId) ? i.expense.categoryId : null))]
    .map(([id, its]) => {
      const c = id ? categoryById.get(id)! : null
      return {
        categoryId: id,
        name: c?.name ?? '未分類',
        emoji: c?.emoji ?? null,
        color: c?.color ?? null,
        archived: !!c?.archivedAt,
        ...row(its, shown),
      }
    })
    .sort(byAmount)

  // エリア別
  const areaRow = (key: string, its: ReportItem[]): AreaRow => {
    const a = areaById.get(key)
    const parent = a?.kind === 'city' && a.parentId ? areaById.get(a.parentId) : undefined
    return {
      key,
      kind: key === UNCLASSIFIED || !a ? 'none' : a.kind,
      name: key === UNCLASSIFIED || !a ? '未分類' : a.name,
      flag: a?.flag ?? null,
      archived: !!a?.archivedAt,
      countryId: parent?.id ?? null,
      countryName: parent?.name ?? null,
      countryFlag: parent?.flag ?? null,
      ...row(its, shown),
    }
  }
  const keyed = firm.map((i) => ({ i, k: areaKeys(i.expense, areaById) }))
  const byCity: AreaRow[] = [...group(keyed, (x) => x.k.city)].map(([key, xs]) => areaRow(key, xs.map((x) => x.i))).sort(byAmount)
  const byCountry: CountryRow[] = [...group(keyed, (x) => x.k.country)]
    .map(([key, xs]) => {
      const cities =
        areaById.get(key)?.kind === 'country'
          ? [...group(xs, (x) => x.k.city)].map(([ck, cxs]) => areaRow(ck, cxs.map((x) => x.i))).sort(byAmount)
          : []
      return { ...areaRow(key, xs.map((x) => x.i)), cities }
    })
    .sort(byAmount)

  // 日別（旅行全体の最小日〜最大日。支出のない日も0で出す）
  const byDay: DayRow[] = []
  if (dates.length > 0) {
    const perDate = group(firm, (i) => i.expense.date)
    const n = dayCount(dates[0], dates[dates.length - 1])
    for (let k = 0; k < n; k++) {
      const d = addDays(dates[0], k)
      byDay.push({ date: d, ...row(perDate.get(d) ?? [], shown) })
    }
  }

  // タグ別（支出単位で数える。Set で同一タグの重複を防ぐ）
  const perTag = new Map<string, ReportItem[]>()
  for (const i of firm) {
    for (const tid of new Set(i.expense.tagIds)) {
      if (!tagById.has(tid)) continue
      const arr = perTag.get(tid)
      if (arr) arr.push(i)
      else perTag.set(tid, [i])
    }
  }
  const byTag: TagRow[] = [...perTag]
    .map(([tid, its]) => {
      const t = tagById.get(tid)!
      return { tagId: tid, name: t.name, emoji: t.emoji, archived: !!t.archivedAt, ...row(its, shown) }
    })
    .sort(byAmount)
  const untagged = row(firm.filter((i) => i.expense.tagIds.filter((t) => validTagIds.has(t)).length === 0), shown)

  const sortedItems = [...items].sort(
    (a, b) => b.expense.date.localeCompare(a.expense.date) || b.expense.createdAt.localeCompare(a.expense.createdAt) || b.expense.id.localeCompare(a.expense.id),
  )

  return {
    viewpoint,
    summary,
    unsettled,
    byCategory,
    byCountry,
    byCity,
    byDay,
    byTag,
    untagged,
    items: sortedItems,
    classification: classificationStatus(state.expenses),
  }
}
