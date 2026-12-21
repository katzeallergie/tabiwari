/**
 * 分類の入力補助（端末ごとの設定）。純粋ロジックと、localStorage への薄い読み書き。
 *  - エリアの前回値: 旅行 + 入力者ごと。新規登録の成功時だけ更新する。
 *    「共通・移動」「未選択」では記憶を上書きしない（次回の初期値は最後に選んだ都市のまま）。
 *    アーカイブ済み・存在しない都市は引き継がない。
 *  - 最近使ったタグ順 / カテゴリの使用回数順
 */
import type { Area, Category, Expense, Tag } from '@shared/types'

/** localStorage 互換の最小インターフェース（テストでは Map で代用する） */
export interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export function lastAreaKey(tripId: string, viewerId: string): string {
  return `tabiwari.lastArea.${tripId}.${viewerId}`
}

/** 引き継ぐエリアID。記憶が無い・アーカイブ済み・存在しない・都市でないなら null（未選択） */
export function resolveLastArea(remembered: string | null, areas: readonly Area[]): string | null {
  if (!remembered) return null
  const a = areas.find((x) => x.id === remembered)
  return a && a.kind === 'city' && !a.archivedAt ? a.id : null
}

/**
 * 新規登録に成功したあとの「記憶」。選んだのが都市ならそれに更新、
 * 共通・移動・未選択・不明なIDなら今の記憶をそのまま返す。
 */
export function nextLastArea(remembered: string | null, selectedAreaId: string | null, areas: readonly Area[]): string | null {
  const a = selectedAreaId ? areas.find((x) => x.id === selectedAreaId) : undefined
  return a && a.kind === 'city' ? a.id : remembered
}

export function readLastArea(store: KeyValueStore | null, tripId: string, viewerId: string, areas: readonly Area[]): string | null {
  if (!store) return null
  try {
    return resolveLastArea(store.getItem(lastAreaKey(tripId, viewerId)), areas)
  } catch {
    return null
  }
}

/** 新規登録の成功時だけ呼ぶ（過去支出の編集・一括編集・連続分類では呼ばない） */
export function recordLastArea(
  store: KeyValueStore | null,
  tripId: string,
  viewerId: string,
  selectedAreaId: string | null,
  areas: readonly Area[],
): void {
  if (!store) return
  try {
    const key = lastAreaKey(tripId, viewerId)
    const prev = store.getItem(key)
    const next = nextLastArea(prev, selectedAreaId, areas)
    if (next !== prev && next !== null) store.setItem(key, next)
  } catch {
    /* 保存できなくても入力は続ける */
  }
}

/** ブラウザの localStorage（使えなければ null） */
export function browserStore(): KeyValueStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** 選択候補のタグ: アーカイブ済みを除き、最近使った順（未使用は並び順）。selectedIds は常に残す */
export function sortTagsByRecent(tags: readonly Tag[], selectedIds: readonly string[] = []): Tag[] {
  return tags
    .filter((t) => !t.archivedAt || selectedIds.includes(t.id))
    .sort((a, b) => {
      if (a.lastUsedAt && b.lastUsedAt) return b.lastUsedAt.localeCompare(a.lastUsedAt) || a.sortOrder - b.sortOrder
      if (a.lastUsedAt) return -1
      if (b.lastUsedAt) return 1
      return a.sortOrder - b.sortOrder
    })
}

/** カテゴリごとの使用回数 */
export function categoryUsage(expenses: readonly Pick<Expense, 'categoryId'>[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const e of expenses) if (e.categoryId) m.set(e.categoryId, (m.get(e.categoryId) ?? 0) + 1)
  return m
}

/** 選択候補のカテゴリ: アーカイブ済みを除き、使用回数の多い順（同数は並び順） */
export function sortCategoriesByUsage(
  categories: readonly Category[],
  expenses: readonly Pick<Expense, 'categoryId'>[],
  selectedId: string | null = null,
): Category[] {
  const usage = categoryUsage(expenses)
  return categories
    .filter((c) => !c.archivedAt || c.id === selectedId)
    .sort((a, b) => (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0) || a.sortOrder - b.sortOrder)
}
