import { useEffect, useRef } from 'react'
import type { AnimationEvent, ElementType, ReactNode } from 'react'

/** CSS の row-leave（240ms）より少し長い。animationend が来ない場合の保険 */
const FALLBACK_MS = 400

/**
 * leaving が true になると、フェードして左へ抜けながら高さを畳む。終わったら onDone を一度だけ呼ぶ。
 * animationend が届かない場合（バックグラウンドのタブなど）はタイマーで onDone を呼ぶ。
 */
export function Collapsible({
  leaving,
  onDone,
  as: Tag = 'div',
  className,
  children,
}: {
  leaving: boolean
  onDone: () => void
  as?: ElementType
  className?: string
  children: ReactNode
}) {
  const doneRef = useRef<boolean>(false)
  const onDoneRef = useRef<() => void>(onDone)
  useEffect(() => {
    onDoneRef.current = onDone
  })

  useEffect(() => {
    if (!leaving) {
      doneRef.current = false
      return
    }
    const t = setTimeout(() => {
      if (doneRef.current) return
      doneRef.current = true
      onDoneRef.current()
    }, FALLBACK_MS)
    return () => clearTimeout(t)
  }, [leaving])

  function onAnimationEnd(e: AnimationEvent<HTMLElement>): void {
    // 子要素（行の強調など）のアニメーション終了は無視する
    if (e.target !== e.currentTarget || e.animationName !== 'row-leave' || doneRef.current) return
    doneRef.current = true
    onDoneRef.current()
  }

  return (
    <Tag className={className ? `collapsible ${className}` : 'collapsible'} data-leaving={leaving} onAnimationEnd={onAnimationEnd}>
      <div>{children}</div>
    </Tag>
  )
}
