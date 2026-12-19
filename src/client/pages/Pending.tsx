import { useRef, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { remainingCount, routeProgress } from '@shared/journey'
import { formatJpy, formatMoney, parseMinor } from '@shared/money'
import type { Expense } from '@shared/types'
import { EmptyState, ErrorBox, PageHeader } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Collapsible } from '@/components/Collapsible'
import { RowActionSheet, expenseTarget, type RowActionTarget } from '@/components/RowActionSheet'
import { Card } from '@/components/ui/card'
import { RouteCard } from '@/components/RouteCard'
import { api, ApiError } from '@/lib/api'
import { markOwnAction } from '@/lib/completion'
import { nextFocusTarget } from '@/lib/journeyUi'
import { prefersReducedMotion } from '@/lib/motion'
import { useLoaded } from '@/lib/store'
import { useLeaving } from '@/lib/useLeaving'
import { cn, formatDayLong, methodLabel } from '@/lib/utils'
import { pressRowClass, useLongPress } from '@/lib/useLongPress'

function ConfirmRow({
  expense,
  provisionalJpy,
  placeholder = '請求額（円）',
  hasOther,
  onConfirmed,
  onDone,
  onLongPress,
}: {
  expense: Expense
  provisionalJpy: number | null
  placeholder?: string
  /** 自分以外に入力待ちの行が残っているか（Enter キーのラベルを決める） */
  hasOther: boolean
  /** API 成功の直後、この行がまだ表示されているうちに呼ぶ。次の入力欄へフォーカスを移す */
  onConfirmed: (input: HTMLInputElement | null) => void
  onDone: () => void
  onLongPress: () => void
}) {
  const { nameOf, refresh } = useLoaded()
  const lp = useLongPress(onLongPress)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  async function submit() {
    if (busy) return
    const n = parseMinor(value, 'JPY')
    if (n === null) {
      setError('円の金額を数字で入力してください')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await api.put(`/api/expenses/${expense.id}/confirm`, { confirmedJpy: n, expectedVersion: expense.version })
      markOwnAction()
      // 行が消える前に、同じ処理の中でフォーカスを次の欄へ移す（iOS はタイマー越しだとキーボードが閉じる）
      onConfirmed(inputRef.current)
      // 行を畳んでから refresh する（親が行う）
      onDone()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '保存できませんでした。もう一度試してください')
      if (e instanceof ApiError && e.code === 'CONFLICT') void refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="space-y-3 p-3">
      <div {...lp.props} className={cn('-m-1 flex items-start justify-between gap-3 rounded-[10px] p-1', pressRowClass(lp.pressing))}>
        <div className="min-w-0 flex-1">
          <p className={cn('truncate text-[15px] font-semibold', !expense.title && 'text-muted')}>{expense.title || '名称なし'}</p>
          <p className="flex min-w-0 gap-2 text-[13px] text-muted">
            <span className="shrink-0 whitespace-nowrap font-num tabular-nums">{formatDayLong(expense.date)}</span>
            <span className="min-w-0 truncate">{nameOf(expense.payerId)}</span>
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="whitespace-nowrap font-num text-base font-semibold tabular-nums">{formatMoney(expense.amount, expense.currency)}</p>
          {provisionalJpy !== null && (
            <p className="whitespace-nowrap font-num text-[13px] tabular-nums text-warn">暫定 ≒{formatJpy(provisionalJpy)}</p>
          )}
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
          ref={inputRef}
          data-confirm-input
          enterKeyHint={hasOther ? 'next' : 'done'}
          aria-label={`${expense.title || '名称なし'}の${placeholder}`}
          placeholder={placeholder}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="h-12 min-w-0 flex-1 rounded-[10px] border border-line bg-surface px-3 font-num text-lg tabular-nums placeholder:font-sans placeholder:text-base placeholder:text-muted/70 focus:border-rail focus:outline-none focus:ring-2 focus:ring-rail/20"
        />
        {/* 押してもフォーカスを奪わない（入力欄が選択されたままなので、キーボードが閉じない） */}
        <Button
          type="submit"
          disabled={busy || value.trim() === ''}
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
        >
          {busy ? '保存中' : '確定'}
        </Button>
      </form>
      {error && <p className="text-[13px] text-pay">{error}</p>}
    </Card>
  )
}

function Heading({ children, count }: { children: string; count: number }) {
  return (
    <h2 className="flex items-baseline gap-2 px-1 text-[15px] font-bold">
      {children}
      <span className="font-num text-[13px] font-medium tabular-nums text-muted">{count}件</span>
    </h2>
  )
}

function RateRow({ expense: e, onLongPress }: { expense: Expense; onLongPress: () => void }) {
  const lp = useLongPress(onLongPress)
  return (
    <Link
      href={`/expense/${e.id}`}
      {...lp.props}
      className={cn('flex min-h-14 items-center justify-between gap-3 px-4 py-2.5 active:bg-paper', pressRowClass(lp.pressing))}
    >
      <div className="min-w-0 flex-1">
        <p className={cn('truncate text-[15px] font-semibold', !e.title && 'text-muted')}>{e.title || '名称なし'}</p>
        <p className="truncate font-num text-[13px] tabular-nums text-muted">{formatDayLong(e.date)}</p>
      </div>
      <p className="shrink-0 whitespace-nowrap font-num text-base font-semibold tabular-nums">{formatMoney(e.amount, e.currency)}</p>
    </Link>
  )
}

export function PendingPage() {
  const [, navigate] = useLocation()
  const [sheet, setSheet] = useState<RowActionTarget | null>(null)
  const leaving = useLeaving()
  const { state, summary, nameOf, loadError, refresh } = useLoaded()
  const openSheet = (e: Expense) =>
    setSheet(expenseTarget(e, nameOf(e.payerId), methodLabel(e, state.wallets), () => navigate(`/expense/${e.id}`)))
  const listRef = useRef<HTMLDivElement>(null)
  const cardWaiting = summary.views
    .filter(({ expense: e, conv }) => e.method === 'card' && e.currency !== 'JPY' && conv.status !== 'confirmed')
    .sort((a, b) => a.expense.date.localeCompare(b.expense.date) || a.expense.createdAt.localeCompare(b.expense.createdAt))
  const rateWaiting = summary.views.filter(({ expense: e, conv }) => e.method === 'cash' && conv.status === 'pending')
  const rateAllLeaving = rateWaiting.length > 0 && rateWaiting.every(({ expense: e }) => leaving.ids.has(e.id))
  const walletWaiting = summary.views
    .filter(({ expense: e, conv }) => e.method === 'wallet' && conv.status === 'pending')
    .sort((a, b) => a.expense.date.localeCompare(b.expense.date) || a.expense.createdAt.localeCompare(b.expense.createdAt))

  const { counts, views } = summary
  const remaining = remainingCount(counts)
  const progress = routeProgress(views)
  const inputRows = [...cardWaiting, ...walletWaiting].filter(({ expense }) => !leaving.ids.has(expense.id))
  const hasOther = (id: string) => inputRows.some(({ expense }) => expense.id !== id)
  const allClear = cardWaiting.length + walletWaiting.length + rateWaiting.length === 0

  // 連続入力: 確定の API が成功した瞬間に、次の入力欄へフォーカスを移す。
  // 現在の入力欄がまだ DOM にあるうちに行うので、iOS でもキーボードが閉じない。最後の 1 件ならそっと閉じる。
  const focusNextFrom = (current: HTMLInputElement | null) => {
    if (!current) return
    const inputs = [...(listRef.current?.querySelectorAll<HTMLInputElement>('input[data-confirm-input]') ?? [])].filter(
      (el) => el === current || !el.closest('[data-leaving="true"]'),
    )
    const next = nextFocusTarget(inputs, current)
    if (!next) {
      current.blur()
      return
    }
    next.focus({ preventScroll: true })
    next.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }
  // 行が畳まれて位置がずれた分だけ、入力中の欄をそっと見える位置に戻す
  const finishCard = (id: string) =>
    void leaving.finish([id]).then(() => {
      const el = document.activeElement
      if (el instanceof HTMLInputElement && el.dataset.confirmInput !== undefined) {
        el.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
      }
    })

  return (
    <>
      <PageHeader title="未確定" />
      <main className="mx-auto max-w-md space-y-6 px-4 pb-28 pt-1" ref={listRef}>
        {loadError && <ErrorBox message={loadError} onRetry={() => void refresh()} />}

        <RouteCard remaining={remaining} done={progress.total - progress.remaining} total={progress.total} ratio={progress.ratio} />

        {!allClear && (
        <>
        <section className="space-y-2">
          <Heading count={cardWaiting.length}>カード請求額待ち</Heading>
          {cardWaiting.length === 0 ? (
            <EmptyState title="請求額待ちはありません" />
          ) : (
            <>
              <p className="px-1 text-[13px] text-muted">カード明細の請求額（円）を入力します。</p>
              {cardWaiting.map(({ expense, conv }) => (
                <Collapsible key={expense.id} leaving={leaving.ids.has(expense.id)} onDone={() => finishCard(expense.id)}>
                  <ConfirmRow expense={expense} provisionalJpy={conv.status === 'provisional' ? conv.jpy : null} hasOther={hasOther(expense.id)} onConfirmed={focusNextFrom} onDone={() => leaving.begin(expense.id)} onLongPress={() => openSheet(expense)} />
                </Collapsible>
              ))}
            </>
          )}
        </section>

        <section className="space-y-2">
          <Heading count={walletWaiting.length}>ウォレット払いの換算待ち</Heading>
          {walletWaiting.length === 0 ? (
            <EmptyState title="換算待ちはありません" />
          ) : (
            <>
              <p className="px-1 text-[13px] text-muted">
                実際の円負担額を入力するか、
                <Link href="/exchanges" className="inline-flex min-h-11 items-center whitespace-nowrap font-bold text-rail underline">
                  両替を登録
                </Link>
                してください。
              </p>
              {walletWaiting.map(({ expense }) => (
                <Collapsible key={expense.id} leaving={leaving.ids.has(expense.id)} onDone={() => finishCard(expense.id)}>
                  <ConfirmRow expense={expense} provisionalJpy={null} placeholder="実際の円負担額" hasOther={hasOther(expense.id)} onConfirmed={focusNextFrom} onDone={() => leaving.begin(expense.id)} onLongPress={() => openSheet(expense)} />
                </Collapsible>
              ))}
            </>
          )}
        </section>

        <section className="space-y-2">
          <Heading count={rateWaiting.length}>現金の換算待ち</Heading>
          {rateWaiting.length === 0 ? (
            <EmptyState title="換算待ちはありません" />
          ) : (
            <>
              <p className="px-1 text-[13px] text-muted">
                支払った人の
                <Link href="/exchanges" className="inline-flex min-h-11 items-center whitespace-nowrap font-bold text-rail underline">
                  両替を登録
                </Link>
                すると円に換算されます。
              </p>
              <Collapsible
                leaving={rateAllLeaving}
                onDone={() => void leaving.finish(rateWaiting.map(({ expense: e }) => e.id))}
              >
                <ul className="divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface">
                  {rateWaiting.map(({ expense: e }) => (
                    <Collapsible as="li" key={e.id} leaving={!rateAllLeaving && leaving.ids.has(e.id)} onDone={() => void leaving.finish([e.id])}>
                      <RateRow expense={e} onLongPress={() => openSheet(e)} />
                    </Collapsible>
                  ))}
                </ul>
              </Collapsible>
            </>
          )}
        </section>
        </>
        )}
      </main>
      <RowActionSheet
        target={sheet}
        onClose={() => setSheet(null)}
        onDeleted={(id) => {
          setSheet(null)
          leaving.begin(id)
        }}
      />
    </>
  )
}
