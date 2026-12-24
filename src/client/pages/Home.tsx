import { ChartPie, ChevronRight, Plus, Receipt } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation } from 'wouter'
import { settlementMessage } from '@shared/calc'
import { formatJpy, formatMoney, type Currency } from '@shared/money'
import { Avatar, EmptyState, ErrorBox, PageHeader, StatusBadge } from '@/components/common'
import { CategoryMark } from '@/components/ClassifyPickers'
import { Collapsible } from '@/components/Collapsible'
import { FinaleEntryCard } from '@/components/finale/FinaleEntryCard'
import { NotificationBell } from '@/components/NotificationBell'
import { ReceiptSheet } from '@/components/ReceiptSheet'
import { RowActionSheet, expenseTarget, type RowActionTarget } from '@/components/RowActionSheet'
import { useMountFlash, useScrollToFlash } from '@/lib/flash'
import { clearReturnTo } from '@/lib/reportView'
import { useLoaded } from '@/lib/store'
import { useLeaving } from '@/lib/useLeaving'
import { useTweenedNumber } from '@/lib/useTweenedNumber'
import { cn, methodLabel } from '@/lib/utils'
import { pressRowClass, useLongPress } from '@/lib/useLongPress'

/** YYYY-MM-DD → 「12月13日（日）」 */
function dayHeading(s: string): string {
  const [y, m, d] = s.split('-').map(Number)
  const wd = ['日', '月', '火', '水', '木', '金', '土'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
  return `${m}月${d}日（${wd}）`
}

function ExpenseRow({
  href,
  onLongPress,
  flash,
  children,
}: {
  href: string
  onLongPress: () => void
  flash?: { created: boolean }
  children: ReactNode
}) {
  const lp = useLongPress(onLongPress)
  return (
    <Link
      href={href}
      {...lp.props}
      data-flash-row={flash ? 'true' : undefined}
      data-created={flash?.created ? 'true' : undefined}
      className={cn('flex min-h-14 items-center gap-3 px-3 py-2.5 active:bg-paper', pressRowClass(lp.pressing), flash && 'animate-row-flash')}
    >
      {children}
    </Link>
  )
}

export function HomePage() {
  const [, navigate] = useLocation()
  const [sheet, setSheet] = useState<RowActionTarget | null>(null)
  const [receiptOpen, setReceiptOpen] = useState(false)
  const leaving = useLeaving()
  useEffect(() => clearReturnTo(), [])
  const flash = useMountFlash()
  useScrollToFlash(flash)
  const { state, summary, viewerId, nameOf, loadError, refresh } = useLoaded()
  const { firm, withProvisional, counts, pendingByCurrency } = summary
  const members = [...state.members].sort((a, b) => a.sortOrder - b.sortOrder)
  const viewer = state.members.find((m) => m.id === viewerId)!
  const categoryById = new Map(state.categories.map((c) => [c.id, c]))
  const waiting = counts.provisional + counts.pending
  const pendingText = (Object.entries(pendingByCurrency) as [Currency, number][])
    .map(([c, v]) => formatMoney(v, c))
    .join('、')
  const list = [...summary.views].sort((a, b) =>
    a.expense.date === b.expense.date ? b.expense.createdAt.localeCompare(a.expense.createdAt) : b.expense.date.localeCompare(a.expense.date),
  )
  const groups: { date: string; items: typeof list }[] = []
  for (const v of list) {
    const last = groups[groups.length - 1]
    if (last && last.date === v.expense.date) last.items.push(v)
    else groups.push({ date: v.expense.date, items: [v] })
  }
  const indexOf = (id: string) => Math.max(0, members.findIndex((m) => m.id === id))

  const msg = settlementMessage(firm, viewerId, nameOf)
  const msgProv = settlementMessage(withProvisional, viewerId, nameOf)
  const msgColor = msg.kind === 'receive' ? 'text-receive' : msg.kind === 'pay' ? 'text-pay' : 'text-muted'
  const waitParts = [
    counts.provisional > 0 ? `請求待ち${counts.provisional}` : null,
    counts.pending > 0 ? `換算待ち${counts.pending}` : null,
  ].filter(Boolean)
  const settleAmount = useTweenedNumber(msg.kind === 'none' ? 0 : msg.amount, msg.kind)
  const totalShown = useTweenedNumber(firm.total)
  const showStub = counts.provisional > 0 || waiting > 0 || pendingText !== ''

  return (
    <>
      <PageHeader
        title={state.trip.name}
        back={<img src="/logo.png?v=2" alt="" width={32} height={32} className="-ml-0.5 aspect-square h-8 w-8 shrink-0" />}
        right={
          <div className="-mr-2 flex items-center">
            <NotificationBell />
            <Link
              href="/settings"
              className="flex h-11 max-w-[6.5rem] items-center whitespace-nowrap pr-2 text-sm font-semibold text-rail"
              aria-label={`表示: ${viewer.name}（設定を開く）`}
            >
              <span className="truncate rounded-full bg-rail-soft px-2.5 py-1">{viewer.name}</span>
            </Link>
          </div>
        }
      />
      <main className="mx-auto max-w-md space-y-5 px-4 pb-52 pt-1">
        {loadError && <ErrorBox message={loadError} onRetry={() => void refresh()} />}

        <section aria-label="精算" className="relative overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_6px_16px_rgba(23,32,29,0.10)]">
          <span className="absolute inset-y-0 left-0 w-1.5 bg-ticket" aria-hidden />
          <div className="pb-1 pl-7 pr-5 pt-5">
            <p className={cn('text-[15px] font-semibold', msgColor)}>{msg.text}</p>
            <p className={cn('mt-1 font-num text-[52px] font-bold leading-none tracking-[-0.01em] tabular-nums', msg.kind === 'none' ? 'text-muted' : 'text-ink')}>
              {msg.kind === 'none' ? '¥0' : formatJpy(settleAmount)}
            </p>
          </div>
          <div className="flex justify-end pb-1 pl-7 pr-2">
            <button
              type="button"
              onClick={() => setReceiptOpen(true)}
              className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold text-rail active:bg-rail-soft"
            >
              <Receipt className="h-4 w-4" aria-hidden />
              旅のレシート
            </button>
          </div>
          {showStub && (
            <>
              <div className="ticket-perforation" aria-hidden>
                <span />
              </div>
              <div className="space-y-0.5 py-2.5 pl-7 pr-5 text-[13px]">
                {counts.provisional > 0 && (
                  <p>
                    カード暫定分を含めると{' '}
                    <span className="font-num text-[15px] font-semibold tabular-nums">
                      {msgProv.kind === 'none' ? '¥0' : formatJpy(msgProv.amount)}
                    </span>
                    {msgProv.kind !== 'none' && msgProv.text !== msg.text && <span className="text-muted">（{msgProv.text}）</span>}
                  </p>
                )}
                {waiting > 0 && (
                  <p className="flex items-center justify-between gap-3">
                    <span className="min-w-0">
                      未確定 <span className="font-num tabular-nums">{waiting}</span>件（{waitParts.join('・')}）
                    </span>
                    <Link href="/pending" className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap font-bold text-rail underline">
                      確認する
                    </Link>
                  </p>
                )}
                {pendingText !== '' && <p className="text-muted">換算待ちの {pendingText} は合計に未反映</p>}
              </div>
            </>
          )}
        </section>

        <section aria-label="合計" className="rounded-[14px] border border-line bg-surface p-4">
          <div className="flex items-baseline justify-between gap-3">
            <p className="whitespace-nowrap text-[15px] font-bold">合計</p>
            <p className="font-num text-2xl font-bold tabular-nums">{formatJpy(totalShown)}</p>
          </div>
          <table className="mt-2 w-full text-sm">
            <thead>
              <tr className="text-left text-[13px] text-muted">
                <th className="py-1" />
                <th className="whitespace-nowrap py-1 text-right font-semibold">支払った</th>
                <th className="whitespace-nowrap py-1 pl-3 text-right font-semibold">負担分</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const t = firm.members.find((x) => x.memberId === m.id)!
                return (
                  <tr key={m.id} className="border-t border-line">
                    <td className="break-words py-2.5 pr-2 font-semibold">{m.name}</td>
                    <td className="whitespace-nowrap py-2.5 text-right font-num text-[15px] tabular-nums">{formatJpy(t.paid)}</td>
                    <td className="whitespace-nowrap py-2.5 pl-3 text-right font-num text-[15px] tabular-nums">{formatJpy(t.owed)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>

        <Link
          href="/report"
          className="-mt-2 flex min-h-12 items-center gap-3 rounded-[14px] border border-line bg-surface px-4 text-[15px] font-bold active:bg-paper"
        >
          <ChartPie className="h-5 w-5 shrink-0 text-rail" aria-hidden />
          <span className="min-w-0 flex-1 truncate">レポートで内訳を見る</span>
          <ChevronRight className="h-5 w-5 shrink-0 text-muted" aria-hidden />
        </Link>

        <FinaleEntryCard trip={state.trip} />

        <section>
          <h2 className="mb-2 flex items-baseline gap-2 px-1 text-[15px] font-bold">
            支出履歴
            <span className="font-num text-[13px] font-medium tabular-nums text-muted">{list.length}件</span>
          </h2>
          {list.length === 0 ? (
            <EmptyState title="まだ支出がありません" hint="下の「支出を追加」から登録できます。" />
          ) : (
            <div className="space-y-4">
              {groups.map((g) => {
                const groupLeaving = g.items.every((v) => leaving.ids.has(v.expense.id))
                return (
                <Collapsible key={g.date} leaving={groupLeaving} onDone={() => void leaving.finish(g.items.map((v) => v.expense.id))}>
                  <h3 className="mb-1.5 px-1 font-num text-[13px] font-semibold text-muted">{dayHeading(g.date)}</h3>
                  <ul className="divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface">
                    {g.items.map(({ expense: e, conv }) => (
                      <Collapsible
                        as="li"
                        key={e.id}
                        leaving={!groupLeaving && leaving.ids.has(e.id)}
                        onDone={() => void leaving.finish([e.id])}
                      >
                        <ExpenseRow
                          href={`/expense/${e.id}`}
                          flash={flash?.id === e.id ? { created: flash.created } : undefined}
                          onLongPress={() =>
                            setSheet(expenseTarget(e, nameOf(e.payerId), methodLabel(e, state.wallets), () => navigate(`/expense/${e.id}`)))
                          }
                        >
                          <Avatar name={nameOf(e.payerId)} index={indexOf(e.payerId)} />
                          <div className="min-w-0 flex-1">
                            <p className={cn('truncate text-[15px] font-semibold', !e.title && 'text-muted')}>{e.title || '名称なし'}</p>
                            <p className="flex items-center gap-1.5 text-[13px] text-muted">
                              {e.categoryId && categoryById.get(e.categoryId) && <CategoryMark category={categoryById.get(e.categoryId)!} />}
                              <span className="truncate">
                                {[e.categoryId ? categoryById.get(e.categoryId)?.name : null, methodLabel(e, state.wallets)].filter(Boolean).join(' · ')}
                              </span>
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="whitespace-nowrap font-num text-base font-semibold tabular-nums">{formatMoney(e.amount, e.currency)}</p>
                            {e.currency !== 'JPY' && (
                              <p className="flex items-center justify-end gap-1.5 whitespace-nowrap font-num text-[13px] tabular-nums text-muted">
                                {conv.jpy === null ? '—' : `${conv.status === 'confirmed' ? '' : '≒'}${formatJpy(conv.jpy)}`}
                                <StatusBadge status={conv.status} />
                              </p>
                            )}
                          </div>
                        </ExpenseRow>
                      </Collapsible>
                    ))}
                  </ul>
                </Collapsible>
                )
              })}
            </div>
          )}
        </section>
      </main>

      <ReceiptSheet open={receiptOpen} onOpenChange={setReceiptOpen} />

      <RowActionSheet
        target={sheet}
        onClose={() => setSheet(null)}
        onDeleted={(id) => {
          setSheet(null)
          leaving.begin(id)
        }}
      />

      <div className="pointer-events-none fixed inset-x-0 bottom-16 z-20 safe-bottom">
        <div className="mx-auto max-w-md px-4 pb-3">
          <Link
            href="/expense/new"
            className="pointer-events-auto flex h-14 items-center justify-center gap-2 whitespace-nowrap rounded-[14px] bg-rail text-lg font-bold text-white shadow-[0_6px_16px_rgba(23,32,29,0.22)] active:bg-rail-dark"
          >
            <Plus className="h-6 w-6" />
            支出を追加
          </Link>
        </div>
      </div>
    </>
  )
}
