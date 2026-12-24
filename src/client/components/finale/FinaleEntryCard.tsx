import { ChevronRight, PawPrint } from 'lucide-react'
import { Link } from 'wouter'
import { finaleEntry, monthDay } from '@/lib/finale'

interface TripDates {
  endDate?: string | null
  timezone?: string | null
}

/**
 * ホームの入口。帰国日（旅行の現地日付）以降だけ出す控えめな切符。それ以外は何も出さない。
 * 見せるだけで、精算や旅行の状態は何も変えない。
 */
export function FinaleEntryCard({ trip, now }: { trip: TripDates; now?: Date }) {
  if (finaleEntry(trip, now).kind !== 'open') return null
  return (
    <Link
      href="/finale"
      className="relative -mt-2 flex min-h-14 items-center gap-3 overflow-hidden rounded-[14px] border border-line bg-surface py-2 pl-5 pr-4 active:bg-paper"
    >
      <span className="absolute inset-y-0 left-0 w-1.5 bg-ticket" aria-hidden />
      <PawPrint className="h-5 w-5 shrink-0 text-rail" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-bold">旅のおわりの切符</span>
        <span className="block truncate text-[13px] text-muted">コットがおかえりを言いたいみたい</span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-muted" aria-hidden />
    </Link>
  )
}

/** 設定の入口。帰国日前は見られない旨だけ（中身のネタバレはしない） */
export function FinaleSettingsRow({ trip, now }: { trip: TripDates; now?: Date }) {
  const entry = finaleEntry(trip, now)
  if (entry.kind === 'none') return null
  if (entry.kind === 'before') {
    return (
      <div className="flex min-h-14 items-center justify-between gap-3 px-4 py-2" aria-disabled="true">
        <span className="font-semibold text-muted">旅のおわり</span>
        <span className="shrink-0 text-[13px] text-muted">{monthDay(entry.endDate)}から見られます</span>
      </div>
    )
  }
  return (
    <Link href="/finale" className="flex min-h-14 items-center justify-between gap-3 px-4 py-2 active:bg-paper">
      <span className="font-semibold">旅のおわり</span>
      <ChevronRight className="h-5 w-5 shrink-0 text-muted" />
    </Link>
  )
}
