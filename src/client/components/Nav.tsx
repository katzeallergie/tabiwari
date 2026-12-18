import { ArrowLeftRight, Clock, Home, Settings } from 'lucide-react'
import { Link, useLocation } from 'wouter'
import { cn } from '@/lib/utils'

export function BottomNav({ pendingCount }: { pendingCount: number }) {
  const [loc] = useLocation()
  const items = [
    { href: '/', label: 'ホーム', icon: Home },
    { href: '/exchanges', label: '両替', icon: ArrowLeftRight },
    { href: '/pending', label: '未確定', icon: Clock, badge: pendingCount },
    { href: '/settings', label: '設定', icon: Settings },
  ]
  return (
    <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur" aria-label="メインメニュー">
      <ul className="mx-auto grid max-w-md grid-cols-4">
        {items.map(({ href, label, icon: Icon, badge }) => {
          const active = href === '/' ? loc === '/' : loc.startsWith(href)
          return (
            <li key={href}>
              <Link
                href={href}
                className={cn('relative flex h-16 flex-col items-center justify-center gap-0.5 text-xs font-semibold', active ? 'text-brand-700' : 'text-slate-500')}
              >
                <span className="relative">
                  <Icon className="h-6 w-6" />
                  {!!badge && (
                    <span className="absolute -right-3 -top-1.5 min-w-5 rounded-full bg-rose-600 px-1 text-center text-[11px] leading-5 text-white">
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
