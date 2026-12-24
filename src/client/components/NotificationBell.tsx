import { Bell } from 'lucide-react'
import { Link } from 'wouter'
import { useUnread } from '@/lib/notifStore'

/** ホームのヘッダのベル。未読があれば数字のバッジを付ける */
export function NotificationBell() {
  const unread = useUnread()
  return (
    <Link
      href="/notifications"
      className="relative flex h-11 w-10 shrink-0 items-center justify-center rounded-full text-rail active:bg-rail-soft"
      aria-label={unread > 0 ? `通知（未読${unread}件）` : '通知'}
    >
      <Bell className="h-6 w-6" strokeWidth={2} aria-hidden />
      {unread > 0 && (
        <span
          data-testid="bell-badge"
          className="absolute right-0.5 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-pay px-1 font-num text-[12px] font-bold leading-none text-white"
        >
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </Link>
  )
}
