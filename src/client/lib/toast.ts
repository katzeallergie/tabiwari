import { useSyncExternalStore } from 'react'

export interface ToastState {
  id: number
  message: string
  leaving: boolean
}

const VISIBLE_MS = 2400
const EXIT_MS = 160

let current: ToastState | null = null
let seq = 0
let timers: ReturnType<typeof setTimeout>[] = []
const listeners = new Set<() => void>()

function emit(next: ToastState | null): void {
  current = next
  listeners.forEach((l) => l())
}

/** トーストを出す。同時に出るのは 1 つだけで、新しいものが古いものを置き換える。 */
export function showToast(message: string): void {
  timers.forEach(clearTimeout)
  const id = ++seq
  emit({ id, message, leaving: false })
  timers = [
    setTimeout(() => emit({ id, message, leaving: true }), VISIBLE_MS),
    setTimeout(() => emit(null), VISIBLE_MS + EXIT_MS),
  ]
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
