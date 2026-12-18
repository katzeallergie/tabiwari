import { useEffect, useState } from 'react'
import { prefersReducedMotion } from './motion'

export interface FlashEntry {
  id: string
  /** 新規作成か（true なら強調に加えて軽いフェードインも付ける） */
  created: boolean
}

let pending: FlashEntry | null = null

/** 保存直後に呼ぶ。次に一覧が表示されたとき、この ID の行を強調する。 */
export function setFlash(id: string, created = false): void {
  pending = { id, created }
}

/** 強調対象の ID を一度だけ取り出す（取り出すと消える） */
export function takeFlash(): string | null {
  return takeFlashEntry()?.id ?? null
}

export function takeFlashEntry(): FlashEntry | null {
  const v = pending
  pending = null
  return v
}

/**
 * 一覧画面のマウント時に強調対象を受け取る。
 * StrictMode で初期化関数が二重に呼ばれても消えないよう、読むのは render、消すのは effect で行う。
 */
export function useMountFlash(): FlashEntry | null {
  const [entry] = useState<FlashEntry | null>(() => pending)
  useEffect(() => {
    pending = null
  }, [])
  return entry
}

/** 強調する行（data-flash-row）が画面外なら中央へスクロールする。ScrollManager の復元より後に走る。 */
export function useScrollToFlash(entry: FlashEntry | null): void {
  useEffect(() => {
    if (!entry) return
    const raf = requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>('[data-flash-row="true"]')
      if (!el) return
      const r = el.getBoundingClientRect()
      // 固定ヘッダー（約64px）と下部のボタン+ナビ（約150px）を避けた可視範囲
      if (r.top < 72 || r.bottom > window.innerHeight - 160) {
        el.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
      }
    })
    return () => cancelAnimationFrame(raf)
  }, [entry])
}
