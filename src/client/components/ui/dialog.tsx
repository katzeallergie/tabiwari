import * as D from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'

export function Sheet({
  open,
  onOpenChange,
  title,
  children,
  footer,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="motion-overlay fixed inset-0 z-40 bg-ink/40" />
        <D.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="motion-sheet fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[20px] bg-surface"
        >
          <div className="shrink-0 px-5 pb-1 pt-2">
            <div className="mx-auto mb-1 h-1 w-10 rounded-full bg-line" aria-hidden />
            <div className="flex items-center justify-between gap-2">
              <D.Title className="min-w-0 flex-1 truncate text-lg font-bold">{title}</D.Title>
              <D.Close
                className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted active:bg-subtle"
                aria-label="閉じる"
              >
                <X className="h-5 w-5" />
              </D.Close>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-5 pb-4 pt-2 [&_input]:min-w-0">
            {children}
          </div>
          {footer ? (
            <div className="safe-bottom shrink-0 border-t border-line bg-surface px-5 pb-3 pt-3 shadow-[0_-4px_12px_rgba(23,32,29,0.06)]">
              {footer}
            </div>
          ) : (
            <div className="safe-bottom" />
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  message,
  confirmLabel,
  busy,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  message: string
  confirmLabel: string
  busy?: boolean
  onConfirm: () => void
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="motion-overlay fixed inset-0 z-[60] bg-ink/50" />
        <D.Content
          aria-describedby={undefined}
          className="motion-dialog fixed left-1/2 top-1/2 z-[70] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-surface p-5 shadow-xl"
        >
          <D.Title className="text-lg font-bold">{title}</D.Title>
          <p className="mt-2 text-muted">{message}</p>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <D.Close className="h-12 rounded-[10px] bg-subtle font-semibold active:bg-line">キャンセル</D.Close>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className="h-12 whitespace-nowrap rounded-[10px] bg-pay font-semibold text-white active:opacity-90 disabled:opacity-50"
            >
              {busy ? '削除中…' : confirmLabel}
            </button>
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
