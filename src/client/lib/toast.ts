import { useSyncExternalStore } from 'react'
import type { Currency } from '@shared/money'
import { prefs } from './prefs'

interface ToastBase {
  id: number
  leaving: boolean
}
/** これまでの黒いピル（削除メッセージなど） */
export interface TextToast extends ToastBase {
  kind: 'text'
  message: string
}
/** 登録できたことを知らせる紙の切符。猫（catId）は設定オフ・再送・抽選なしのとき null */
export interface TicketToast extends ToastBase {
  kind: 'ticket'
  expenseId: string
  title: string
  amount: number
  currency: Currency
  firstTime: boolean
  catId: string | null
  /** 達成したマイルストーンのコットの一言（最大 2 件。無ければ空） */
  milestones: string[]
}
/** 「すべて確定しました」の切符 */
export interface DoneToast extends ToastBase {
  kind: 'done'
  catId: string | null
}
export type ToastState = TextToast | TicketToast | DoneToast

const VISIBLE_MS = 2400
const TICKET_VISIBLE_MS = 2600
/** マイルストーンの一言が付くときは、読めるだけ少し長く */
const TICKET_MILESTONE_VISIBLE_MS = 4200
const DONE_VISIBLE_MS = 2200
const EXIT_MS = 160

let current: ToastState | null = null
let seq = 0
let timers: ReturnType<typeof setTimeout>[] = []
const listeners = new Set<() => void>()

function emit(next: ToastState | null): void {
  current = next
  listeners.forEach((l) => l())
}

/** 同時に出るのは 1 つだけ。新しいものは古いものを（その演出ごと）すぐ置き換える。 */
function present(make: (id: number, leaving: boolean) => ToastState, visibleMs: number): void {
  timers.forEach(clearTimeout)
  const id = ++seq
  emit(make(id, false))
  timers = [setTimeout(() => emit(make(id, true)), visibleMs), setTimeout(() => emit(null), visibleMs + EXIT_MS)]
}

export function showToast(message: string): void {
  present((id, leaving) => ({ kind: 'text', id, leaving, message }), VISIBLE_MS)
}

export interface RecordedTicket {
  expenseId: string
  title: string
  amount: number
  currency: Currency
  firstTime: boolean
  /** 再生する演出 id。null なら切符だけ */
  effectId: string | null
  /** 達成したマイルストーンの一言（切符の下部に出す。最大 2 件） */
  milestones?: string[]
}

/** 新規登録に成功したときの切符。演出の設定がオフなら猫は出さない（切符は必ず出る） */
export function showRecordedTicket(t: RecordedTicket): void {
  const catId = prefs.getKotPlay() ? t.effectId : null
  const milestones = (t.milestones ?? []).slice(0, 2)
  present(
    (id, leaving) => ({ kind: 'ticket', id, leaving, expenseId: t.expenseId, title: t.title, amount: t.amount, currency: t.currency, firstTime: t.firstTime, catId, milestones }),
    milestones.length > 0 ? TICKET_MILESTONE_VISIBLE_MS : TICKET_VISIBLE_MS,
  )
}

/** 未確定がすべて確定したときの切符 */
export function showCompletionTicket(): void {
  const catId = prefs.getKotPlay() ? 'cheer' : null
  present((id, leaving) => ({ kind: 'done', id, leaving, catId }), DONE_VISIBLE_MS)
}

function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export function useToast(): ToastState | null {
  return useSyncExternalStore(subscribe, () => current)
}

/** 削除トースト用に題名を切り詰める */
export function truncateTitle(title: string, max = 16): string {
  const chars = Array.from(title)
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : title
}

/** 「〇〇」を削除しました（題名が空なら 支出を削除しました） */
export function deletedExpenseMessage(title: string): string {
  const t = title.trim()
  return t ? `「${truncateTitle(t)}」を削除しました` : '支出を削除しました'
}

