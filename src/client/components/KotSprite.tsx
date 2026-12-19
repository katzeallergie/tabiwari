import type { CSSProperties } from 'react'
import { SPRITE_FRAMES, type KotSprite as SpriteName } from '@shared/kot'

/** 素材を差し替えたときだけ上げる（/kot/* は長期キャッシュのため） */
const SPRITE_VERSION = '1'

export function spriteUrl(sprite: SpriteName): string {
  return `/kot/${sprite}.webp?v=${SPRITE_VERSION}`
}

/** n コマ横並びのスプライトで、frame（0 始まり）番目を表示する background-position。単一コマなら先頭 */
export function framePosition(sprite: SpriteName, frame: number): string {
  const n = SPRITE_FRAMES[sprite]
  const f = Math.max(0, Math.min(n - 1, Math.round(frame)))
  return n > 1 ? `${(f / (n - 1)) * 100}% 0` : '0 0'
}

/** スプライト用の style。サイズに依存せず、%指定でコマを切り替えられる */
export function spriteStyle(sprite: SpriteName, frame = 0, size = 80): CSSProperties {
  const n = SPRITE_FRAMES[sprite]
  return {
    width: size,
    height: size,
    backgroundImage: `url(${spriteUrl(sprite)})`,
    backgroundRepeat: 'no-repeat',
    backgroundSize: `${n * 100}% 100%`,
    backgroundPosition: framePosition(sprite, frame),
  }
}

const loading = new Map<SpriteName, Promise<boolean>>()

/**
 * スプライトを先読みする。失敗・タイムアウトでも例外にせず false を返す（演出は付加機能なので、無くても記録は成立する）。
 * 同じ素材は一度だけ取得する。
 */
export function preloadSprite(sprite: SpriteName, timeoutMs = 4000): Promise<boolean> {
  const cached = loading.get(sprite)
  if (cached) return cached
  const p = new Promise<boolean>((resolve) => {
    const img = new Image()
    const timer = setTimeout(() => resolve(false), timeoutMs)
    img.onload = () => {
      clearTimeout(timer)
      resolve(true)
    }
    img.onerror = () => {
      clearTimeout(timer)
      resolve(false)
    }
    img.src = spriteUrl(sprite)
  }).then((ok) => {
    // 失敗は覚えず、次回また試せるようにする
    if (!ok) loading.delete(sprite)
    return ok
  })
  loading.set(sprite, p)
  return p
}

/** 装飾なので読み上げない。静止画のコマを 1 つ表示する */
export function KotSprite({
  sprite,
  frame = 0,
  size = 80,
  silhouette = false,
  className,
  style,
}: {
  sprite: SpriteName
  frame?: number
  size?: number
  /** 未発見用のシルエット */
  silhouette?: boolean
  className?: string
  style?: CSSProperties
}) {
  return (
    <span
      aria-hidden
      className={className}
      style={{
        display: 'inline-block',
        ...spriteStyle(sprite, frame, size),
        ...(silhouette ? { filter: 'brightness(0)', opacity: 0.14 } : {}),
        ...style,
      }}
    />
  )
}
