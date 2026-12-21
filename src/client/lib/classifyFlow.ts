/**
 * 連続分類の進行状態（画面に依存しない純粋な状態遷移）。
 * 対象は開始時点の「カテゴリ未設定」を並べたスナップショット。分類してもキューは動かないので、
 * 戻る・スキップ・再開で順番がずれない。
 */
import type { Expense } from '@shared/types'

export interface FlowState {
  queue: string[]
  /** 次に見せる位置（queue.length なら終了） */
  pos: number
  /** この回で付けたカテゴリ（支出ID → カテゴリID） */
  assigned: Record<string, string>
  skipped: string[]
}

/**
 * 古い日付から新しい日付へ（同じ日は登録順）。旅の流れに沿って思い出しやすく、
 * 同じ街・同じ日が続くのでエリアも揃えやすい。
 */
export function buildFlowQueue(expenses: readonly Pick<Expense, 'id' | 'date' | 'createdAt' | 'categoryId'>[]): string[] {
  return expenses
    .filter((e) => e.categoryId === null)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .map((e) => e.id)
}

export function initFlow(queue: readonly string[]): FlowState {
  return { queue: [...queue], pos: 0, assigned: {}, skipped: [] }
}

export function currentId(s: FlowState): string | null {
  return s.queue[s.pos] ?? null
}

export function isFinished(s: FlowState): boolean {
  return s.pos >= s.queue.length
}

/** カテゴリが保存できたので次へ。id が今の支出と違う（二重送信・古い応答）なら何もしない */
export function applied(s: FlowState, id: string, categoryId: string): FlowState {
  if (currentId(s) !== id) return s
  return { ...s, pos: s.pos + 1, assigned: { ...s.assigned, [id]: categoryId }, skipped: s.skipped.filter((x) => x !== id) }
}

/** 保存せずに次へ。すでに分類した支出（戻って来たもの）をスキップしても分類は消さない */
export function skip(s: FlowState): FlowState {
  const id = currentId(s)
  if (id === null) return s
  const skipped = id in s.assigned || s.skipped.includes(id) ? s.skipped : [...s.skipped, id]
  return { ...s, pos: s.pos + 1, skipped }
}

/** 1件前へ。先頭では動かない */
export function back(s: FlowState): FlowState {
  return s.pos > 0 ? { ...s, pos: s.pos - 1 } : s
}

export function canBack(s: FlowState): boolean {
  return s.pos > 0
}

/** 進捗表示 3/24（終了後は total/total） */
export function progress(s: FlowState): { n: number; total: number } {
  return { n: Math.min(s.pos + 1, s.queue.length), total: s.queue.length }
}

export function assignedCount(s: FlowState): number {
  return Object.keys(s.assigned).length
}

/** スキップしたまま残っているもの（あとで分類したものは含まない） */
export function remainingSkipped(s: FlowState): string[] {
  return s.skipped.filter((id) => !(id in s.assigned))
}
