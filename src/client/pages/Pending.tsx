import { useRef, useState } from 'react'
import { Link } from 'wouter'
import { formatJpy, formatMoney, parseMinor } from '@shared/money'
import type { Expense } from '@shared/types'
import { EmptyState, ErrorBox, PageHeader } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { api, ApiError } from '@/lib/api'
import { useLoaded } from '@/lib/store'
import { formatDay } from '@/lib/utils'

function ConfirmRow({
  expense,
  provisionalJpy,
  placeholder = '請求額（円）',
  onDone,
}: {
  expense: Expense
  provisionalJpy: number | null
  placeholder?: string
  onDone: () => void
}) {
  const { nameOf, refresh } = useLoaded()
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    if (busy) return
    const n = parseMinor(value, 'JPY')
    if (n === null) {
      setError('日本円の金額を入力してください')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await api.put(`/api/expenses/${expense.id}/confirm`, { confirmedJpy: n, expectedVersion: expense.version })
      await refresh()
      onDone()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '保存に失敗しました')
      if (e instanceof ApiError && e.code === 'CONFLICT') void refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="space-y-3 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={expense.title ? 'truncate font-semibold' : 'truncate font-semibold text-slate-400'}>{expense.title || '名称未入力'}</p>
          <p className="truncate text-xs text-slate-500">
            {formatDay(expense.date)} · {nameOf(expense.payerId)}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-bold tabular-nums">{formatMoney(expense.amount, expense.currency)}</p>
          {provisionalJpy !== null && <p className="text-xs text-amber-700">暫定 ≒{formatJpy(provisionalJpy)}</p>}
        </div>
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <input
          inputMode="numeric"
          enterKeyHint="done"
          aria-label={`${expense.title || '名称未入力'}の${placeholder}`}
          placeholder={placeholder}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="h-12 min-w-0 flex-1 rounded-xl border border-slate-300 px-3 text-lg tabular-nums focus:border-brand-500 focus:outline-2 focus:outline-brand-500/30"
        />
        <Button type="submit" disabled={busy || value.trim() === ''}>
          {busy ? '…' : '確定'}
        </Button>
      </form>
      {error && <p className="text-sm text-rose-600">{error}</p>}
    </Card>
  )
}

export function PendingPage() {
  const { summary, loadError, refresh } = useLoaded()
  const listRef = useRef<HTMLDivElement>(null)
  const cardWaiting = summary.views
    .filter(({ expense: e, conv }) => e.method === 'card' && e.currency !== 'JPY' && conv.status !== 'confirmed')
    .sort((a, b) => a.expense.date.localeCompare(b.expense.date) || a.expense.createdAt.localeCompare(b.expense.createdAt))
  const rateWaiting = summary.views.filter(({ expense: e, conv }) => e.method === 'cash' && conv.status === 'pending')
  const walletWaiting = summary.views
    .filter(({ expense: e, conv }) => e.method === 'wallet' && conv.status === 'pending')
    .sort((a, b) => a.expense.date.localeCompare(b.expense.date) || a.expense.createdAt.localeCompare(b.expense.createdAt))

  // 連続入力: 確定したら次の入力欄にフォーカスを移す
  const focusNext = () => {
    setTimeout(() => listRef.current?.querySelector<HTMLInputElement>('input')?.focus(), 150)
  }

  return (
    <>
      <PageHeader title="未確定" />
      <main className="mx-auto max-w-md space-y-6 p-4 pb-28" ref={listRef}>
        {loadError && <ErrorBox message={loadError} onRetry={() => void refresh()} />}

        <section className="space-y-2">
          <h2 className="px-1 text-sm font-bold text-slate-500">カード請求額待ち（{cardWaiting.length}件）</h2>
          {cardWaiting.length === 0 ? (
            <EmptyState title="請求額待ちはありません" />
          ) : (
            <>
              <p className="px-1 text-xs text-slate-500">カード明細を見ながら、請求された日本円を入力してください。利用日の古い順です。</p>
              {cardWaiting.map(({ expense, conv }) => (
                <ConfirmRow key={expense.id} expense={expense} provisionalJpy={conv.status === 'provisional' ? conv.jpy : null} onDone={focusNext} />
              ))}
            </>
          )}
        </section>

        <section className="space-y-2">
          <h2 className="px-1 text-sm font-bold text-slate-500">外貨ウォレット払い 換算待ち（{walletWaiting.length}件）</h2>
          {walletWaiting.length === 0 ? (
            <EmptyState title="換算待ちのウォレット払いはありません" />
          ) : (
            <>
              <p className="px-1 text-xs text-slate-500">
                決済時に自動両替された場合は、実際の円負担額を入力してください。事前に両替した残高から払った場合は、そのウォレットの両替履歴を登録すると自動で換算されます。
                <Link href="/exchanges" className="ml-1 font-bold text-brand-700 underline">
                  両替を登録
                </Link>
              </p>
              {walletWaiting.map(({ expense }) => (
                <ConfirmRow key={expense.id} expense={expense} provisionalJpy={null} placeholder="実際の円負担額" onDone={focusNext} />
              ))}
            </>
          )}
        </section>

        <section className="space-y-2">
          <h2 className="px-1 text-sm font-bold text-slate-500">両替履歴待ちの現金支出（{rateWaiting.length}件）</h2>
          {rateWaiting.length === 0 ? (
            <EmptyState title="換算待ちの現金支出はありません" />
          ) : (
            <>
              <p className="px-1 text-xs text-slate-500">
                支払者の両替履歴が登録されると、自動で円換算されます。
                <Link href="/exchanges" className="ml-1 font-bold text-brand-700 underline">
                  両替を登録
                </Link>
              </p>
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                {rateWaiting.map(({ expense: e }) => (
                  <li key={e.id}>
                    <Link href={`/expense/${e.id}`} className="flex items-center justify-between gap-3 px-4 py-3 active:bg-slate-50">
                      <div className="min-w-0">
                        <p className={e.title ? 'truncate font-semibold' : 'truncate font-semibold text-slate-400'}>{e.title || '名称未入力'}</p>
                        <p className="truncate text-xs text-slate-500">{formatDay(e.date)}</p>
                      </div>
                      <p className="shrink-0 font-bold tabular-nums">{formatMoney(e.amount, e.currency)}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </main>
    </>
  )
}
