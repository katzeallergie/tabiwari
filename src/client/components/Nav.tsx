import { ArrowLeftRight, ChartPie, Clock, Home, Settings } from 'lucide-react'
import { Link, useLocation } from 'wouter'
import { cn } from '@/lib/utils'

export function BottomNav({ pendingCount }: { pendingCount: number }) {
  const [loc] = useLocation()
  const items = [
    { href: '/', label: 'ホーム', icon: Home },
    { href: '/report', label: 'レポート', icon: ChartPie },
    { href: '/exchanges', label: '両替', icon: ArrowLeftRight },
    { href: '/pending', label: '未確定', icon: Clock, badge: pendingCount },
    { href: '/settings', label: '設定', icon: Settings },
  ]
  return (
    <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface" aria-label="メインメニュー">
      <ul className="mx-auto grid max-w-md grid-cols-5">
        {items.map(({ href, label, icon: Icon, badge }) => {
          const active = href === '/' ? loc === '/' : loc.startsWith(href)
          return (
            <li key={href} className="min-w-0">
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex h-16 flex-col items-center justify-center gap-0.5 whitespace-nowrap text-xs font-semibold',
                  active ? 'text-rail' : 'text-muted',
                )}
              >
                {active && <span className="absolute left-1/2 top-0 h-[3px] w-8 -translate-x-1/2 rounded-b-full bg-rail" aria-hidden />}
                <span className="relative">
                  <Icon className="h-6 w-6" />
                  {!!badge && (
                    <span className="absolute -right-3 -top-1.5 min-w-5 rounded-full bg-pay px-1 text-center font-num text-[11px] font-semibold leading-5 tabular-nums text-white">
                      {badge}
                    </span>
                  )}
                </span>
                {label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
