import { useCallback, useEffect, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'

export const LONG_PRESS_MS = 450
export const LONG_PRESS_MOVE_PX = 10

export interface LongPressProps {
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void
  onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void
  onPointerUp: () => void
  onPointerCancel: () => void
  onPointerLeave: () => void
  onContextMenu: (e: ReactMouseEvent<HTMLElement>) => void
  onClickCapture: (e: ReactMouseEvent<HTMLElement>) => void
}

export interface LongPress {
  /** 行要素にそのまま spread する */
  props: LongPressProps
  /** 押下中（長押し確定前）。見た目のフィードバック用 */
  pressing: boolean
}

/**
 * 長押しで action を実行する。タッチ・マウス共通（Pointer Events）。
 * - 450ms 押し続けると発火。10px を超えて動いたらスクロールとみなしてキャンセル。
 * - 発火後に続く click は抑止する（行の通常タップ動作を起こさない）。
 * - contextmenu（右クリック / iOS）は即発火。
 */
export function useLongPress(action: () => void): LongPress {
  const [pressing, setPressing] = useState<boolean>(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const fired = useRef<boolean>(false)
  const actionRef = useRef<() => void>(action)
  useEffect(() => {
    actionRef.current = action
  })

  const clear = useCallback((): void => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    start.current = null
    setPressing(false)
  }, [])

  const fire = useCallback((): void => {
    fired.current = true
    clear()
    actionRef.current()
  }, [clear])

  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current)
  }, [])

  const props: LongPressProps = {
    onPointerDown: (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      fired.current = false
      start.current = { x: e.clientX, y: e.clientY }
      setPressing(true)
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = setTimeout(fire, LONG_PRESS_MS)
    },
    onPointerMove: (e) => {
      const s = start.current
      if (!s) return
      if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > LONG_PRESS_MOVE_PX) clear()
    },
    onPointerUp: clear,
    onPointerCancel: clear,
    onPointerLeave: clear,
    onContextMenu: (e) => {
      e.preventDefault()
      if (!fired.current) fire()
    },
    onClickCapture: (e) => {
      if (fired.current) {
        fired.current = false
        e.preventDefault()
        e.stopPropagation()
      }
    },
  }

  return { props, pressing }
}

/** 長押し対象の行に付ける共通クラス（押下中のフィードバック + iOS の選択/コールアウト抑止） */
export function pressRowClass(pressing: boolean): string {
  return `select-none [-webkit-touch-callout:none] transition-transform duration-150 ${pressing ? 'scale-[0.99] bg-paper' : ''}`
}
