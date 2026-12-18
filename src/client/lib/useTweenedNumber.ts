import { useEffect, useRef, useState } from 'react'
import { prefersReducedMotion } from './motion'

const DURATION_MS = 450

/**
 * 数値が変わったとき、表示だけ旧値から新値へ ease-out cubic で動かす。
 * - マウント時は動かさない。reduce 設定のときは即座に切り替える。
 * - group が変わったとき（例: 支払う↔受け取る）は動かさずに跳ぶ。
 */
export function useTweenedNumber(value: number, group = ''): number {
  const [display, setDisplay] = useState<number>(value)
  const [prevGroup, setPrevGroup] = useState<string>(group)
  const shown = useRef<number>(value)

  // render 中の状態調整（React 推奨パターン）。group が変わったら即座に新しい値へ
  if (prevGroup !== group) {
    setPrevGroup(group)
    setDisplay(value)
  }

  useEffect(() => {
    shown.current = display
  })

  useEffect(() => {
    const from = shown.current
    if (from === value || prefersReducedMotion()) return
    const start = performance.now()
    let raf = 0
    const step = (now: number): void => {
      const t = Math.min(1, (now - start) / DURATION_MS)
      const eased = 1 - Math.pow(1 - t, 3)
      setDisplay(Math.round(from + (value - from) * eased))
      if (t < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value])

  return prefersReducedMotion() ? value : display
}
