import { Loader2, WifiOff } from 'lucide-react'
import type { ReactNode } from 'react'
import { STATUS_LABEL, type ConvStatus } from '@shared/calc'
import { cn } from '@/lib/utils'

const STATUS_STYLE: Partial<Record<ConvStatus, string>> = {
  provisional: 'bg-warn-soft text-warn',
  pending: 'bg-pay-soft text-pay',
}

/** 暫定・換算待ちのときだけ表示する。それ以外は null。 */
export function StatusBadge({ status, className }: { status: ConvStatus; className?: string }) {
  const style = STATUS_STYLE[status]
  if (!style) return null
  return (
    <span className={cn('inline-block shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-semibold leading-4', style, className)}>
      {STATUS_LABEL[status]}
    </span>
  )
}

export function Spinner({ label = '読み込み中…' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-20 text-muted" role="status">
      <Loader2 className="h-8 w-8 animate-spin" />
      <span>{label}</span>
    </div>
  )
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-[14px] border border-pay/30 bg-pay-soft p-4 text-pay" role="alert">
      <div className="flex items-start gap-2">
        <WifiOff className="mt-0.5 h-5 w-5 shrink-0" />
        <p className="min-w-0 flex-1 break-words">{message}</p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 h-11 whitespace-nowrap rounded-[10px] bg-pay px-4 font-semibold text-white active:opacity-90"
        >
          再試行
        </button>
      )}
    </div>
  )
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded-[14px] border border-dashed border-line px-4 py-10 text-center">
      <p className="font-semibold text-ink">{title}</p>
      {hint && <p className="mt-1 text-[13px] text-muted">{hint}</p>}
    </div>
  )
}

export function PageHeader({ title, right, back }: { title: string; right?: ReactNode; back?: ReactNode }) {
  return (
    <header className="safe-top sticky top-0 z-30 bg-paper">
      <div className="mx-auto flex h-14 max-w-md items-center gap-2 px-4">
        {back}
        <h1 className="min-w-0 flex-1 truncate text-xl font-bold">{title}</h1>
        {right && <div className="shrink-0">{right}</div>}
      </div>
    </header>
  )
}

export function Avatar({ name, index, className }: { name: string; index: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold',
        index === 0 ? 'bg-rail-soft text-rail' : 'bg-warn-soft text-warn',
        className,
      )}
    >
      {Array.from(name)[0] ?? '?'}
    </span>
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
    <div
      className="grid gap-1 rounded-[10px] bg-subtle p-1"
      style={{ gridTemplateColumns: `repeat(${cols ?? options.length}, minmax(0, 1fr))` }}
      role="radiogroup"
    >
      {options.map((o) => {
        const on = value === o.value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn(
              'min-h-11 min-w-0 break-words rounded-[8px] border-b-2 px-1.5 text-[15px] font-semibold transition [word-break:keep-all]',
              on ? 'border-rail bg-surface text-ink shadow-sm' : 'border-transparent text-muted active:bg-line/50',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
