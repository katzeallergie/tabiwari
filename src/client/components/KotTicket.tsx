import { PawPrint } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import '../kot.css'

/**
 * 小さな紙の切符。左に黄色の帯、ミシン目と切り欠きをはさんで、右に半券（猫の窓）。
 * 猫は stage（KotStage）に任せ、切符の外へはみ出して動く。
 */
export function KotTicket({
  children,
  stage,
  className,
  motion,
}: {
  children: ReactNode
  stage?: ReactNode
  className?: string
  /** 出入りのアニメーション */
  motion?: 'in' | 'out'
}) {
  return (
    <div className={cn('kot-ticket', motion === 'in' && 'kot-ticket-in', motion === 'out' && 'kot-ticket-out', className)}>
      <div className="kot-shadow">
        <div className="kot-paper">
          <span className="kot-band" aria-hidden />
          <div className="flex min-w-0 flex-1 flex-col justify-center py-2.5 pl-5 pr-3">{children}</div>
          <span className="kot-perf" aria-hidden />
          <div className="kot-stub-window" aria-hidden>
            <PawPrint className="absolute bottom-2.5 left-1/2 h-6 w-6 -translate-x-1/2 text-rail opacity-[0.22]" strokeWidth={1.75} />
          </div>
        </div>
      </div>
      {stage}
    </div>
  )
}
