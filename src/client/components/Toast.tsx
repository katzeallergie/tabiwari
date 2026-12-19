import { useEffect, useState } from 'react'
import { useLocation } from 'wouter'
import { kotById } from '@shared/kot'
import { formatMoney } from '@shared/money'
import { onCompletion } from '@/lib/completion'
import { prefersReducedMotion } from '@/lib/motion'
import { ticketChip } from '@/lib/kotTicket'
import { useStore } from '@/lib/store'
import { showCompletionTicket, useToast, type DoneToast, type TicketToast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { preloadSprite } from './KotSprite'
import { KotStage } from './KotStage'
import { KotTicket } from './KotTicket'

/** スプライトの準備がこの時間内に終わらなければ、猫は出さない（切符だけ見せる） */
const CAT_WAIT_MS = 1200

/** 猫を出してよいか。素材が間に合ったときだけ true（失敗・遅延は黙って切符だけ） */
function useCatReady(catId: string | null): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!catId) return
    // 'cheer' は jump のスプライトを使う
    const sprite = kotById(catId)?.sprite ?? (catId === 'cheer' ? 'jump' : null)
    if (!sprite) return
    let alive = true
    const t0 = performance.now()
    void preloadSprite(sprite, 2500).then((ok) => {
      if (alive && ok && performance.now() - t0 < CAT_WAIT_MS) setReady(true)
    })
    return () => {
      alive = false
    }
  }, [catId])
  return ready
}

/**
 * 画面下部のトースト置き場。下部ナビの上（ホームでは「支出を追加」ボタンの上）に出す。
 * App のルートに 1 つだけ置く。切符（登録・完了）は猫つきで、タップは一切さえぎらない。
 */
export function ToastHost() {
  const toast = useToast()
  const [loc] = useLocation()
  const onHome = loc === '/'

  // 未確定がすべて確定した（store が検知する）
  useEffect(() => onCompletion(showCompletionTicket), [])

  return (
    <div
      className={cn(
        'pointer-events-none fixed inset-x-0 z-30 px-4',
        onHome ? 'bottom-[calc(8.75rem+env(safe-area-inset-bottom))]' : 'bottom-[calc(4.75rem+env(safe-area-inset-bottom))]',
      )}
    >
      <div role="status" aria-live="polite" className="mx-auto flex max-w-md justify-center">
        {toast?.kind === 'text' && (
          <p
            key={toast.id}
            className={cn(
              'max-w-full truncate rounded-[12px] bg-ink px-4 py-3 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(23,32,29,0.22)]',
              toast.leaving ? 'toast-out' : 'toast-in',
            )}
          >
            {toast.message}
          </p>
        )}
        {toast?.kind === 'ticket' && <RecordedTicket key={toast.id} toast={toast} />}
        {toast?.kind === 'done' && <DoneTicket key={toast.id} toast={toast} />}
      </div>
    </div>
  )
}

function RecordedTicket({ toast }: { toast: TicketToast }) {
  const { summary } = useStore()
  const ready = useCatReady(toast.catId)
  // 状態は最新の集計から引く（更新が反映されたら表示も変わる）
  const status = summary?.views.find((v) => v.expense.id === toast.expenseId)?.conv.status
  const chip = ticketChip(status)
  return (
    <KotTicket
      motion={toast.leaving ? 'out' : 'in'}
      stage={ready && toast.catId ? <KotStage effectId={toast.catId} reduced={prefersReducedMotion()} /> : undefined}
    >
      <div className="flex min-w-0 items-center gap-2">
        <p className="shrink-0 whitespace-nowrap text-[13px] font-bold text-rail">記録しました</p>
        {chip && <span className={cn('kot-chip', chip.tone === 'provisional' ? 'kot-chip-warn' : 'kot-chip-pay')}>{chip.label}</span>}
      </div>
      <p className="mt-0.5 truncate text-[15px] font-semibold leading-snug">{toast.title.trim() || '名称なし'}</p>
      <p className="truncate font-num text-[22px] font-bold leading-tight tabular-nums">{formatMoney(toast.amount, toast.currency)}</p>
      {toast.firstTime && (
        <p className="mt-1">
          <span className="kot-chip kot-chip-calm">初めての出会い</span>
        </p>
      )}
    </KotTicket>
  )
}

function DoneTicket({ toast }: { toast: DoneToast }) {
  const ready = useCatReady(toast.catId)
  return (
    <KotTicket
      motion={toast.leaving ? 'out' : 'in'}
      stage={ready && toast.catId ? <KotStage effectId={toast.catId} reduced={prefersReducedMotion()} /> : undefined}
    >
      <p className="truncate text-[17px] font-bold leading-snug">すべて確定しました</p>
      <p className="mt-0.5 truncate text-[13px] text-muted">未確定の支出はありません</p>
    </KotTicket>
  )
}
