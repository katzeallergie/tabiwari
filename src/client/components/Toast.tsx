import { useLocation } from 'wouter'
import { useToast } from '@/lib/toast'
import { cn } from '@/lib/utils'

/**
 * 画面下部のトースト置き場。下部ナビの上（ホームでは「支出を追加」ボタンの上）に出す。
 * App のルートに 1 つだけ置く。
 */
export function ToastHost() {
  const toast = useToast()
  const [loc] = useLocation()
  const onHome = loc === '/'
  return (
    <div
      className={cn(
        'pointer-events-none fixed inset-x-0 z-30 px-4',
        onHome ? 'bottom-[calc(8.75rem+env(safe-area-inset-bottom))]' : 'bottom-[calc(4.75rem+env(safe-area-inset-bottom))]',
      )}
    >
      <div role="status" aria-live="polite" className="mx-auto flex max-w-md justify-center">
        {toast && (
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
      </div>
    </div>
  )
}
