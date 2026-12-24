import { Bell, ChevronLeft, PawPrint, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { kotById } from '@shared/kot'
import type { NotificationItem } from '@shared/push'
import { EmptyState, ErrorBox, PageHeader, Spinner } from '@/components/common'
import { preloadSprite } from '@/components/KotSprite'
import { KotStage } from '@/components/KotStage'
import { KotTicket } from '@/components/KotTicket'
import { setUnread, useDeviceOwner, useUnread } from '@/lib/notifStore'
import { recipientOf, urlToHashRoute } from '@/lib/push'
import { notificationsApi } from '@/lib/pushClient'
import { prefersReducedMotion } from '@/lib/motion'
import { useLoaded } from '@/lib/store'
import { cn } from '@/lib/utils'

/** ISO 時刻 → 「たった今」「5分前」「3時間前」「12月24日 18:05」 */
function timeLabel(iso: string, now = Date.now()): string {
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return ''
  const min = Math.floor((now - t) / 60000)
  if (min < 1) return 'たった今'
  if (min < 60) return `${min}分前`
  if (min < 60 * 24) return `${Math.floor(min / 60)}時間前`
  const d = new Date(t)
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

interface Replay {
  id: string
  run: number
  ok: boolean
  line: string | null
}

export function NotificationsPage() {
  const { state, viewerId } = useLoaded()
  const owner = useDeviceOwner()
  const memberId = recipientOf(owner, viewerId, state.members.map((m) => m.id))
  const unread = useUnread()
  const [, navigate] = useLocation()
  const [items, setItems] = useState<NotificationItem[] | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  const [replay, setReplay] = useState<Replay | null>(null)
  const runRef = useRef(0)
  const reduced = prefersReducedMotion()
  const who = state.members.find((m) => m.id === memberId)?.name

  const load = useCallback(async () => {
    if (!memberId) return
    setError(null)
    try {
      const r = await notificationsApi.list(memberId)
      setItems(r.items)
      setCursor(r.nextCursor)
      setUnread(r.unread)
    } catch (e) {
      setError(navigator.onLine === false ? 'オフラインです。電波の良い場所でもう一度お試しください' : e instanceof Error ? e.message : '読み込めませんでした')
    }
  }, [memberId])

  useEffect(() => {
    // 外部（API）との同期。setState は await の後でのみ呼ばれる
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  async function loadMore() {
    if (!memberId || !cursor || more) return
    setMore(true)
    try {
      const r = await notificationsApi.list(memberId, cursor)
      setItems((cur) => [...(cur ?? []), ...r.items])
      setCursor(r.nextCursor)
    } catch {
      setError('続きを読み込めませんでした')
    } finally {
      setMore(false)
    }
  }

  async function markRead(body: { ids: string[] } | { all: true }) {
    if (!memberId) return
    const now = new Date().toISOString()
    setItems((cur) => cur?.map((i) => ('all' in body || body.ids.includes(i.id) ? { ...i, readAt: i.readAt ?? now } : i)) ?? cur)
    try {
      const r = await notificationsApi.read(memberId, body)
      setUnread(r.unread)
    } catch {
      /* 既読の反映に失敗しても遷移は止めない。次の取得で戻る */
    }
  }

  function open(n: NotificationItem) {
    if (!n.readAt) void markRead({ ids: [n.id] })
    navigate(urlToHashRoute(n.url, window.location.origin))
  }

  async function play(n: NotificationItem) {
    const effect = n.kotEffectId ? kotById(n.kotEffectId) : undefined
    if (!effect) return
    const run = ++runRef.current
    const ok = await preloadSprite(effect.sprite, 2500)
    if (run !== runRef.current) return
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })
    setReplay({ id: effect.id, run, ok, line: n.reactionText })
  }

  return (
    <>
      <PageHeader
        title="通知"
        back={
          <Link href="/" className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink active:bg-subtle" aria-label="ホームに戻る">
            <ChevronLeft className="h-6 w-6" />
          </Link>
        }
        right={
          unread > 0 ? (
            <button
              type="button"
              onClick={() => void markRead({ all: true })}
              className="flex h-11 items-center whitespace-nowrap rounded-full px-3 text-sm font-semibold text-rail active:bg-rail-soft"
            >
              すべて既読
            </button>
          ) : undefined
        }
      />
      <main className="mx-auto max-w-md space-y-3 px-4 pb-16 pt-1">
        {who && <p className="px-1 text-[13px] text-muted">{who}さん宛ての通知</p>}

        {replay && (
          <section aria-label="コットの再生" className="kot-host -mx-4 pt-[108px]">
            <div className="mx-auto max-w-md px-4">
              <KotTicket stage={replay.ok ? <KotStage key={replay.run} effectId={replay.id} reduced={reduced} /> : undefined}>
                <p className="truncate text-[17px] font-bold leading-snug">{kotById(replay.id)?.name}</p>
                {replay.line && <p className="mt-0.5 truncate text-[13px] text-muted">{replay.line}</p>}
              </KotTicket>
            </div>
          </section>
        )}

        {error && <ErrorBox message={error} onRetry={() => void load()} />}
        {!items && !error && <Spinner />}
        {items && items.length === 0 && <EmptyState title="まだ通知はありません" hint="ふたりの支出の追加や変更が、ここに残ります。" />}

        {items && items.length > 0 && (
          <ul className="divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface">
            {items.map((n) => {
              const unreadItem = !n.readAt
              const effect = n.kotEffectId ? kotById(n.kotEffectId) : undefined
              const milestone = n.kind === 'milestone'
              return (
                <li key={n.id} data-unread={unreadItem ? 'true' : 'false'} className="relative">
                  {unreadItem && <span className="absolute inset-y-0 left-0 w-1.5 bg-ticket" aria-hidden />}
                  <button type="button" onClick={() => open(n)} className="block min-h-14 w-full px-4 py-3 pl-5 text-left active:bg-paper">
                    <span className="flex items-start gap-2">
                      {milestone && <Sparkles data-testid="milestone-icon" className="mt-0.5 h-4 w-4 shrink-0 text-[#c79a00]" aria-hidden />}
                      <span className={cn('min-w-0 flex-1 break-words text-[15px] leading-snug', unreadItem ? 'font-bold text-ink' : 'font-semibold text-muted')}>{n.title}</span>
                      <span className="shrink-0 pt-0.5 text-[12px] text-muted">{timeLabel(n.createdAt)}</span>
                    </span>
                    {!milestone && n.amountLine && <span className={cn('mt-0.5 block font-num text-[15px] tabular-nums', unreadItem ? 'text-ink' : 'text-muted')}>{n.amountLine}</span>}
                    {n.reactionText && (
                      <span className="mt-0.5 flex items-center gap-1 text-[13px] text-muted">
                        <PawPrint className="h-3.5 w-3.5 shrink-0 text-rail" aria-hidden />
                        <span className="min-w-0 break-words">{n.reactionText}</span>
                      </span>
                    )}
                  </button>
                  {effect && (
                    <div className="pb-2 pl-5 pr-4">
                      <button
                        type="button"
                        onClick={() => void play(n)}
                        className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold text-rail active:bg-rail-soft"
                      >
                        <PawPrint className="h-4 w-4" aria-hidden />
                        コットを見る
                      </button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}

        {cursor && (
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={more}
            className="flex h-12 w-full items-center justify-center rounded-[14px] border border-line bg-surface font-semibold active:bg-paper disabled:opacity-50"
          >
            {more ? '読み込み中…' : 'もっと見る'}
          </button>
        )}

        {!memberId && (
          <p className="flex items-center gap-2 text-[13px] text-muted">
            <Bell className="h-4 w-4" aria-hidden />
            通知の対象が決まっていません
          </p>
        )}
      </main>
    </>
  )
}
