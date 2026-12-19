import { useEffect, useState } from 'react'
import type { TransitionEvent } from 'react'
import { prefersReducedMotion } from '@/lib/motion'
import { usesRun, walkDurationMs } from '@/lib/journeyUi'
import { cn } from '@/lib/utils'
import { preloadSprite, spriteStyle } from './KotSprite'
import '../receipt.css'

const CAT = 52

interface Move {
  seq: number
  dur: number
  dir: 1 | -1
  run: boolean
}

/**
 * 路線: 左の丸（出発）から右の黄色い丸（ゴール）へ。猫は確認済み割合の位置に立つ。
 * 割合が変わると、猫がその位置まで歩く（遠ければ走る）。最初の表示は歩かずにその場所へ置く。
 * 動き軽減のときは移動せず、置くだけ。
 */
function RouteTrack({ ratio }: { ratio: number }) {
  const [pos, setPos] = useState(ratio)
  const [seen, setSeen] = useState(ratio)
  const [move, setMove] = useState<Move | null>(null)

  if (seen !== ratio) {
    setSeen(ratio)
    setPos(ratio)
    setMove(
      prefersReducedMotion()
        ? null
        : { seq: (move?.seq ?? 0) + 1, dur: walkDurationMs(seen, ratio), dir: ratio > seen ? 1 : -1, run: usesRun(seen, ratio) },
    )
  }

  useEffect(() => {
    void preloadSprite('walk')
    void preloadSprite('run')
    void preloadSprite('idle')
  }, [])

  // transitionend が届かない場合（バックグラウンドのタブなど）の保険
  useEffect(() => {
    if (!move) return
    const t = setTimeout(() => setMove(null), move.dur + 150)
    return () => clearTimeout(t)
  }, [move])

  const moveStyle = {
    transform: `translateX(${pos * 100}%)`,
    transition: move ? `transform ${move.dur}ms cubic-bezier(0.45, 0, 0.55, 1)` : 'none',
  }
  const onEnd = (e: TransitionEvent<HTMLElement>) => {
    if (e.target === e.currentTarget && e.propertyName === 'transform') setMove(null)
  }

  const sprite = move ? (move.run ? 'run' : 'walk') : 'idle'
  const arrived = ratio >= 1

  return (
    <div className="relative mt-0.5 h-[54px]" role="img" aria-label={`確認済み ${Math.round(ratio * 100)}%`}>
      {/* 路線: 先の道は薄く、進んだ分を濃く */}
      <span className="absolute inset-x-1.5 bottom-[4.5px] h-[3px] rounded-full bg-rail/20" aria-hidden />
      <span className="absolute inset-x-1.5 bottom-[4.5px] h-[3px] overflow-hidden rounded-full" aria-hidden>
        <span className="route-mover absolute inset-y-0 left-[-2px] block" style={{ width: 'calc(100% - 56px)', ...moveStyle }}>
          <span className="absolute inset-y-0 w-[100vw] rounded-full bg-rail" style={{ right: 'calc(100% - 26px)' }} />
        </span>
      </span>
      <span className="absolute bottom-0 left-0 h-3 w-3 rounded-full bg-rail" aria-hidden />
      <span
        className={cn('absolute bottom-0 right-0 h-3 w-3 rounded-full bg-ticket ring-2 ring-ink/15', arrived && 'ring-rail/40')}
        aria-hidden
      />
      {/* 猫: 移動中は歩く・走る、止まったらお座り */}
      <span
        className="route-mover pointer-events-none absolute left-[4px] top-[-1px] block"
        style={{ width: 'calc(100% - 68px)', height: CAT, ...moveStyle }}
        onTransitionEnd={onEnd}
        aria-hidden
      >
        <span
          className={cn('block', move && (move.run ? 'kot-frames-run' : 'kot-frames-walk'))}
          style={{ ...spriteStyle(sprite, 0, CAT), transform: move && move.dir < 0 ? 'scaleX(-1)' : undefined }}
        />
      </span>
    </div>
  )
}

export function RouteCard({ remaining, done, total, ratio }: { remaining: number; done: number; total: number; ratio: number }) {
  return (
    <div className="rounded-[14px] border border-line bg-surface px-4 pb-2 pt-2.5">
      <div className="flex items-baseline justify-between gap-3 leading-5">
        <p aria-live="polite" className="min-w-0 truncate text-[15px] font-semibold">
          {remaining > 0 ? (
            <>
              残り <span className="font-num text-xl font-bold leading-5 tabular-nums">{remaining}</span> 件
            </>
          ) : (
            '未確定はありません'
          )}
        </p>
        {total > 0 && (
          <p className="shrink-0 whitespace-nowrap font-num text-[13px] tabular-nums text-muted">
            確認済み {done} / {total}
          </p>
        )}
      </div>
      {total > 0 && <RouteTrack ratio={ratio} />}
    </div>
  )
}
