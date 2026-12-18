import * as D from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'

export function Sheet({
  open,
  onOpenChange,
  title,
  children,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  children: ReactNode
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-slate-900/40" />
        <D.Content
          aria-describedby={undefined}
          className="safe-bottom fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-xl"
        >
          <div className="mb-4 flex items-center justify-between">
            <D.Title className="text-lg font-bold">{title}</D.Title>
            <D.Close className="rounded-full p-2 text-slate-500 active:bg-slate-100" aria-label="閉じる">
              <X className="h-5 w-5" />
            </D.Close>
          </div>
          {children}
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
        <D.Overlay className="fixed inset-0 z-[60] bg-slate-900/50" />
        <D.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-[70] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-5 shadow-xl"
        >
          <D.Title className="text-lg font-bold">{title}</D.Title>
          <p className="mt-2 text-slate-600">{message}</p>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <D.Close className="h-12 rounded-xl bg-slate-100 font-semibold active:bg-slate-200">キャンセル</D.Close>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className="h-12 rounded-xl bg-rose-600 font-semibold text-white active:bg-rose-700 disabled:opacity-50"
            >
              {busy ? '削除中…' : confirmLabel}
            </button>
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
