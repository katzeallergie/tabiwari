import { useEffect, useRef } from 'react'
import { formatJpy } from '@shared/money'
import type { CategoryRow, DayRow } from '@shared/report'
import { cn } from '@/lib/utils'

/** 未分類・色なしの中立色 */
export const NEUTRAL_COLOR = '#b3bab6'

export const pct = (share: number): string => {
  const p = share * 100
  if (p <= 0) return '0%'
  if (p < 1) return '<1%'
  return `${Math.round(p)}%`
}

/** カテゴリの色（画面間で統一。未分類は中立色） */
export const categoryColor = (r: Pick<CategoryRow, 'categoryId' | 'color'>): string => (r.categoryId && r.color ? r.color : NEUTRAL_COLOR)

const R = 52
const C = 2 * Math.PI * R

/** カテゴリ別ドーナツ。スライスはタップで絞り込み（切符の目打ちのような細い隙間を空ける） */
export function Donut({
  rows,
  centerLabel,
  centerValue,
  selected,
  onSelect,
}: {
  rows: CategoryRow[]
  centerLabel: string
  centerValue: number
  selected: (r: CategoryRow) => boolean
  onSelect: (r: CategoryRow) => void
}) {
  const total = rows.reduce((s, r) => s + r.amount, 0)
  const anySel = rows.some(selected)
  const gap = rows.length > 1 ? 1.6 : 0
  let offset = 0
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[236px]">
      <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90" role="img" aria-label={`${centerLabel} ${formatJpy(centerValue)}`}>
        <circle cx="70" cy="70" r={R} fill="none" stroke="var(--color-subtle)" strokeWidth="20" />
        {total > 0 &&
          rows.map((r) => {
            const len = (r.amount / total) * C
            const dash = Math.max(0, len - gap)
            const sel = selected(r)
            const el = (
              <circle
                key={r.categoryId ?? 'none'}
                cx="70"
                cy="70"
                r={R}
                fill="none"
                stroke={categoryColor(r)}
                strokeWidth={sel ? 24 : 20}
                strokeDasharray={`${dash} ${C - dash}`}
                strokeDashoffset={-offset}
                opacity={anySel && !sel ? 0.3 : 1}
                className="donut-arc cursor-pointer"
                style={{ ['--dash' as string]: dash, ['--c' as string]: C }}
                onClick={() => onSelect(r)}
              />
            )
            offset += len
            return el
          })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-[12px] font-semibold text-muted">{centerLabel}</span>
        <span className="font-num text-[24px] font-bold leading-tight tabular-nums">{formatJpy(centerValue)}</span>
      </div>
    </div>
  )
}

const WD = ['日', '月', '火', '水', '木', '金', '土']
const parts = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return { m, d, wd: new Date(Date.UTC(y, m - 1, d)).getUTCDay() }
}
const shortAmount = (n: number) => (n >= 10000 ? `${Math.round(n / 1000) / 10}万` : n.toLocaleString('ja-JP'))

/** 日別の縦棒。支出のない日も並べ、横スクロール。最新の日付が見える位置から始める */
export function DayBars({
  rows,
  selectedDate,
  dateFrom,
  dateTo,
  onSelect,
}: {
  rows: DayRow[]
  selectedDate: string | null
  dateFrom?: string | null
  dateTo?: string | null
  onSelect: (date: string) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollLeft = el.scrollWidth
  }, [rows.length])
  const max = Math.max(1, ...rows.map((r) => r.amount))
  const ranged = !!(dateFrom || dateTo)
  const inRange = (d: string) => (!dateFrom || d >= dateFrom) && (!dateTo || d <= dateTo)
  return (
    <div ref={scroller} className="-mx-4 overflow-x-auto overscroll-x-contain px-4 pb-1" role="group" aria-label="日別の支出">
      <ul className="flex min-w-full items-end gap-1" style={{ width: rows.length * 42 }}>
        {rows.map((r) => {
          const { m, d, wd } = parts(r.date)
          const sel = selectedDate === r.date
          const dim = ranged && !inRange(r.date)
          const h = r.amount > 0 ? Math.max(6, Math.round((r.amount / max) * 108)) : 0
          return (
            <li key={r.date} className="min-w-0 flex-1" style={{ minWidth: 38 }}>
              <button
                type="button"
                onClick={() => onSelect(r.date)}
                aria-pressed={sel}
                aria-label={`${m}月${d}日 ${r.count > 0 ? formatJpy(r.amount) : '支出なし'}`}
                className={cn('flex w-full flex-col items-center justify-end rounded-lg pb-1 active:bg-subtle', sel && 'bg-ticket/25', dim && 'opacity-40')}
              >
                <span className={cn('mb-1 h-4 font-num text-[11px] font-semibold leading-4 tabular-nums', r.amount > 0 ? 'text-ink' : 'text-transparent')}>
                  {r.amount > 0 ? shortAmount(r.amount) : '0'}
                </span>
                <span className="flex h-[112px] w-full items-end justify-center">
                  {h > 0 ? (
                    <span className={cn('day-bar w-[22px] rounded-t-[5px]', sel ? 'bg-rail-dark' : 'bg-rail')} style={{ height: h }} />
                  ) : (
                    <span className="h-[3px] w-[14px] rounded-full bg-line" />
                  )}
                </span>
                <span className="mt-1 font-num text-[12px] font-semibold leading-4 tabular-nums">{`${m}/${d}`}</span>
                <span className={cn('text-[11px] leading-3', wd === 0 ? 'text-pay' : wd === 6 ? 'text-rail' : 'text-muted')}>{WD[wd]}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
