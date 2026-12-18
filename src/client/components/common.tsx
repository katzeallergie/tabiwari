import { Loader2, WifiOff } from 'lucide-react'
import type { ReactNode } from 'react'
import { STATUS_LABEL, type ConvStatus } from '@shared/calc'
import { cn } from '@/lib/utils'

const STATUS_STYLE: Record<ConvStatus, string> = {
  confirmed: 'bg-emerald-100 text-emerald-800',
  cash: 'bg-sky-100 text-sky-800',
  provisional: 'bg-amber-100 text-amber-800',
  pending: 'bg-rose-100 text-rose-800',
}

export function StatusBadge({ status, className }: { status: ConvStatus; className?: string }) {
  return (
    <span className={cn('inline-block shrink-0 rounded-full px-2 py-0.5 text-xs font-bold', STATUS_STYLE[status], className)}>
      {STATUS_LABEL[status]}
    </span>
  )
}

export function Spinner({ label = '読み込み中…' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-20 text-slate-500" role="status">
      <Loader2 className="h-8 w-8 animate-spin" />
      <span>{label}</span>
    </div>
  )
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-800" role="alert">
      <div className="flex items-start gap-2">
        <WifiOff className="mt-0.5 h-5 w-5 shrink-0" />
        <p className="min-w-0 break-words">{message}</p>
      </div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-3 h-10 rounded-lg bg-rose-600 px-4 font-semibold text-white active:bg-rose-700">
          再試行
        </button>
      )}
    </div>
  )
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 px-4 py-10 text-center">
      <p className="font-semibold text-slate-700">{title}</p>
      {hint && <p className="mt-1 text-sm text-slate-500">{hint}</p>}
    </div>
  )
}

export function PageHeader({ title, right, back }: { title: string; right?: ReactNode; back?: ReactNode }) {
  return (
    <header className="safe-top sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-md items-center gap-2 px-4">
        {back}
        <h1 className="min-w-0 flex-1 truncate text-lg font-bold">{title}</h1>
        {right}
      </div>
    </header>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  cols,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  cols?: number
}) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cols ?? options.length}, minmax(0, 1fr))` }} role="radiogroup">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'min-h-12 rounded-xl border px-2 text-base font-semibold transition active:scale-[0.98]',
            value === o.value ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-700',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
