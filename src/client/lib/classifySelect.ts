/**
 * 一括編集の純粋ロジック（画面に依存しない）。選択集合の操作・日付ごとの全選択・未分類の絞り込み・
 * 200件ごとの分割実行。円換算額は呼び出し側が summarize() で得た結果をそのまま渡す（ここでは換算しない）。
 */
import type { ExpenseView } from '@shared/calc'
import type { Expense } from '@shared/types'

/** POST /api/expenses/classify が1回で受け付ける上限 */
export const CLASSIFY_CHUNK = 200

export function chunk<T>(list: readonly T[], size: number = CLASSIFY_CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

export function toggleId(sel: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(sel)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}

export type DayState = 'none' | 'some' | 'all'

export function dayState(sel: ReadonlySet<string>, dayIds: readonly string[]): DayState {
  if (dayIds.length === 0) return 'none'
  const n = dayIds.filter((id) => sel.has(id)).length
  return n === 0 ? 'none' : n === dayIds.length ? 'all' : 'some'
}

/** その日が全選択なら全解除、そうでなければ（一部選択でも）全選択 */
export function toggleDay(sel: ReadonlySet<string>, dayIds: readonly string[]): Set<string> {
  const next = new Set(sel)
  if (dayState(sel, dayIds) === 'all') for (const id of dayIds) next.delete(id)
  else for (const id of dayIds) next.add(id)
  return next
}

/** 選択のうち、いま見えているものだけ（絞り込みで隠れた選択に操作を適用しない） */
export function restrictTo(sel: ReadonlySet<string>, visibleIds: Iterable<string>): Set<string> {
  const visible = new Set(visibleIds)
  return new Set([...sel].filter((id) => visible.has(id)))
}

export function removeIds(sel: ReadonlySet<string>, ids: Iterable<string>): Set<string> {
  const next = new Set(sel)
  for (const id of ids) next.delete(id)
  return next
}

/** 未分類 = エリアまたはカテゴリが未設定（タグは含めない） */
export function isUnclassified(e: Pick<Expense, 'areaId' | 'categoryId'>): boolean {
  return e.areaId === null || e.categoryId === null
}

export function filterViews(views: readonly ExpenseView[], unclassifiedOnly: boolean): ExpenseView[] {
  return unclassifiedOnly ? views.filter((v) => isUnclassified(v.expense)) : [...views]
}

export interface DayGroup {
  date: string
  items: ExpenseView[]
}

/** 新しい日付が上。同じ日は登録の新しい順（ホームの支出履歴と同じ並び） */
export function groupByDate(views: readonly ExpenseView[]): DayGroup[] {
  const sorted = [...views].sort((a, b) =>
    a.expense.date === b.expense.date ? b.expense.createdAt.localeCompare(a.expense.createdAt) : b.expense.date.localeCompare(a.expense.date),
  )
  const groups: DayGroup[] = []
  for (const v of sorted) {
    const last = groups[groups.length - 1]
    if (last && last.date === v.expense.date) last.items.push(v)
    else groups.push({ date: v.expense.date, items: [v] })
  }
  return groups
}

export interface SelectionTotal {
  count: number
  /** 円換算できているものの合計（換算待ちは含まない） */
  jpy: number
  /** 換算待ちで合計に含まれていない件数 */
  unconverted: number
  /** 確定以外（両替レート・暫定）を含むか */
  approximate: boolean
}

/** 選択中の支出の円換算額の合計。換算は summarize() の結果（views）をそのまま使う */
export function selectionTotal(views: readonly ExpenseView[], sel: ReadonlySet<string>): SelectionTotal {
  let count = 0
  let jpy = 0
  let unconverted = 0
  let approximate = false
  for (const v of views) {
    if (!sel.has(v.expense.id)) continue
    count += 1
    if (v.conv.jpy === null) unconverted += 1
    else jpy += v.conv.jpy
    if (v.conv.status !== 'confirmed') approximate = true
  }
  return { count, jpy, unconverted, approximate }
}

/** 選択中の支出に付いているタグ（タグID → 付いている件数）。タグ解除の候補用 */
export function tagCounts(expenses: readonly Expense[], sel: ReadonlySet<string>): Map<string, number> {
  const m = new Map<string, number>()
  for (const e of expenses) {
    if (!sel.has(e.id)) continue
    for (const t of e.tagIds) m.set(t, (m.get(t) ?? 0) + 1)
  }
  return m
}

export interface ChunkResult {
  /** 反映できた id（成功したチャンク分） */
  done: string[]
  /** 反映できなかった id（失敗したチャンク以降） */
  failed: string[]
  error: unknown
}

/** size 件ずつ順に実行する。失敗したらそこで止め、反映済みと未反映を分けて返す（選択を保ったまま再試行できる） */
export async function runInChunks(
  ids: readonly string[],
  apply: (chunkIds: string[]) => Promise<unknown>,
  size: number = CLASSIFY_CHUNK,
): Promise<ChunkResult> {
  const done: string[] = []
  const parts = chunk(ids, size)
  for (let i = 0; i < parts.length; i++) {
    try {
      await apply(parts[i])
      done.push(...parts[i])
    } catch (error) {
      return { done, failed: parts.slice(i).flat(), error }
    }
  }
  return { done, failed: [], error: null }
}
