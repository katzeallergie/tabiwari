import { AlertTriangle, Plus } from 'lucide-react'
import { Link } from 'wouter'
import { settlementMessage, type Settlement } from '@shared/calc'
import { formatJpy, formatMoney, type Currency } from '@shared/money'
import { EmptyState, ErrorBox, PageHeader, StatusBadge } from '@/components/common'
import { Card } from '@/components/ui/card'
import { useLoaded, useStore } from '@/lib/store'
import { cn, formatDay, methodLabel } from '@/lib/utils'

function SettlementBlock({ s, viewerId, label, tone }: { s: Settlement; viewerId: string; label: string; tone: 'main' | 'sub' }) {
  const { nameOf } = useStore()
  const msg = settlementMessage(s, viewerId, nameOf)
  const color = msg.kind === 'receive' ? 'text-emerald-600' : msg.kind === 'pay' ? 'text-rose-600' : 'text-slate-500'
  return (
    <div className={cn(tone === 'sub' && 'border-t border-dashed border-slate-200 pt-3')}>
      <p className="text-xs font-bold text-slate-500">{label}</p>
      <p className={cn('mt-0.5 font-semibold text-slate-700', tone === 'main' ? 'text-base' : 'text-sm')}>{msg.text}</p>
      <p className={cn('font-extrabold tabular-nums', color, tone === 'main' ? 'text-4xl' : 'text-2xl')}>
        {msg.kind === 'none' ? '¥0' : formatJpy(msg.amount)}
      </p>
    </div>
  )
}

export function HomePage() {
  const { state, summary, viewerId, nameOf, loadError, refresh } = useLoaded()
  const { firm, withProvisional, counts, pendingByCurrency } = summary
  const members = [...state.members].sort((a, b) => a.sortOrder - b.sortOrder)
  const viewer = state.members.find((m) => m.id === viewerId)!
  const waiting = counts.provisional + counts.pending
  const pendingText = (Object.entries(pendingByCurrency) as [Currency, number][])
    .map(([c, v]) => formatMoney(v, c))
    .join('、')
  const list = [...summary.views].sort((a, b) =>
    a.expense.date === b.expense.date ? b.expense.createdAt.localeCompare(a.expense.createdAt) : b.expense.date.localeCompare(a.expense.date),
  )

  return (
    <>
      <PageHeader
        title={state.trip.name}
        right={
          <Link href="/settings" className="shrink-0 rounded-full bg-brand-50 px-3 py-1 text-sm font-bold text-brand-700">
            {viewer.name}
          </Link>
        }
      />
      <main className="mx-auto max-w-md space-y-4 p-4 pb-44">
        {loadError && <ErrorBox message={loadError} onRetry={() => void refresh()} />}

        <Card className="space-y-3">
          <SettlementBlock s={firm} viewerId={viewerId} label="精算（確定・現金分）" tone="main" />
          {counts.provisional > 0 && (
            <SettlementBlock s={withProvisional} viewerId={viewerId} label={`暫定カード分（${counts.provisional}件）を含めた場合`} tone="sub" />
          )}
          {waiting > 0 ? (
            <div className="flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900" role="status">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0">
                <p className="font-bold">最終精算は未完了です</p>
                <p>
                  {counts.provisional > 0 && `カード請求額待ち ${counts.provisional}件（暫定）`}
                  {counts.provisional > 0 && counts.pending > 0 && '、'}
                  {counts.pending > 0 && `換算待ち ${counts.pending}件`}
                </p>
                {counts.pending > 0 && (
                  <p className="mt-1">換算待ち（{pendingText}）は円換算の合計に含まれていません。</p>
                )}
                <Link href="/pending" className="mt-1 inline-block font-bold underline">
                  未確定一覧を開く
                </Link>
              </div>
            </div>
          ) : (
            summary.views.length > 0 && <p className="text-sm font-semibold text-emerald-700">未確定・換算待ちはありません</p>
          )}
          {counts.cash > 0 && (
            <p className="text-xs text-slate-500">現金・ウォレット払いの円換算は、両替履歴を追加・変更すると変わります。</p>
          )}
        </Card>

        <Card>
          <div className="flex items-baseline justify-between">
            <p className="text-sm font-bold text-slate-500">旅行費用の合計（円換算済み）</p>
            <p className="text-2xl font-extrabold tabular-nums">{formatJpy(firm.total)}</p>
          </div>
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500">
                <th className="py-1 font-semibold" />
                <th className="py-1 text-right font-semibold">支払額</th>
                <th className="py-1 text-right font-semibold">負担額</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const t = firm.members.find((x) => x.memberId === m.id)!
                return (
                  <tr key={m.id} className="border-t border-slate-100">
                    <td className="break-words py-2 pr-2 font-semibold">
                      {m.name}
                      {m.id === viewerId && <span className="ml-1 text-xs text-brand-700">（あなた）</span>}
                    </td>
                    <td className="py-2 text-right tabular-nums">{formatJpy(t.paid)}</td>
                    <td className="py-2 text-right tabular-nums">{formatJpy(t.owed)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Card>

        <section>
          <h2 className="mb-2 px-1 text-sm font-bold text-slate-500">支出履歴（{list.length}件）</h2>
          {list.length === 0 ? (
            <EmptyState title="まだ支出がありません" hint="下の「支出を追加」から登録しましょう" />
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
              {list.map(({ expense: e, conv }) => (
                <li key={e.id}>
                  <Link href={`/expense/${e.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-slate-50">
                    <div className="min-w-0 flex-1">
                      <p className={cn('truncate font-semibold', !e.title && 'text-slate-400')}>{e.title || '名称未入力'}</p>
                      <p className="truncate text-xs text-slate-500">
                        {formatDay(e.date)} · {nameOf(e.payerId)} · {methodLabel(e, state.wallets)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-bold tabular-nums">{formatMoney(e.amount, e.currency)}</p>
                      <p className="flex items-center justify-end gap-1.5 text-xs tabular-nums text-slate-500">
                        {e.currency !== 'JPY' && (conv.jpy === null ? '— 円' : `${conv.status === 'confirmed' ? '' : '≒'}${formatJpy(conv.jpy)}`)}
                        <StatusBadge status={conv.status} />
                      </p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      <div className="fixed inset-x-0 bottom-16 z-20 safe-bottom pointer-events-none">
        <div className="mx-auto max-w-md px-4 pb-3">
          <Link
            href="/expense/new"
            className="pointer-events-auto flex h-14 items-center justify-center gap-2 rounded-2xl bg-brand-600 text-lg font-bold text-white shadow-lg active:bg-brand-700"
          >
            <Plus className="h-6 w-6" />
            支出を追加
          </Link>
        </div>
      </div>
    </>
  )
}
