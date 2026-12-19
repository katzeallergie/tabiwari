import * as D from '@radix-ui/react-dialog'
import { Receipt as ReceiptIcon, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'wouter'
import { settlementMessage } from '@shared/calc'
import { methodBreakdown, receiptBars } from '@shared/journey'
import { formatJpy, formatMoney, type Currency } from '@shared/money'
import { dateRange, formatReceiptRange } from '@/lib/journeyUi'
import { prefersReducedMotion } from '@/lib/motion'
import { useLoaded } from '@/lib/store'
import { cn } from '@/lib/utils'
import { spriteStyle } from './KotSprite'
import '../receipt.css'

/** print: 紙が出る / bars: 棒が動く / stamp: 印が押される / done: 最終状態 */
type Phase = 'print' | 'bars' | 'stamp' | 'done'

const PRINT_MS = 900
const BAR_MS = 700
const BAR_STAGGER_MS = 120
const STAMP_MS = 560

function Row({ label, note, amount, strong }: { label: string; note?: string; amount: string; strong?: boolean }) {
  return (
    <div className={cn('flex items-baseline gap-1.5 py-[3px]', strong && 'font-bold')}>
      <span className="min-w-0 truncate whitespace-nowrap">{label}</span>
      {note && <span className="shrink-0 whitespace-nowrap font-num text-[12px] tabular-nums text-muted">{note}</span>}
      <span className="rc-leader" aria-hidden />
      <span className={cn('shrink-0 whitespace-nowrap font-num tabular-nums', strong ? 'text-[17px]' : 'text-[15px]')}>{amount}</span>
    </div>
  )
}

function Heading({ children }: { children: string }) {
  return <h3 className="mb-1.5 whitespace-nowrap text-[12px] font-bold tracking-[0.18em] text-muted">{children}</h3>
}

function Bar({ from, to, phase, index, tone }: { from: number; to: number; phase: Phase; index: number; tone: string }) {
  const scale = phase === 'print' ? from : to
  return (
    <div className="rc-bar" aria-hidden>
      <span
        className={tone}
        style={{
          transform: `scaleX(${scale})`,
          transition: phase === 'bars' ? `transform ${BAR_MS}ms cubic-bezier(0.3, 0.7, 0.2, 1) ${index * BAR_STAGGER_MS}ms` : 'none',
        }}
      />
    </div>
  )
}

function ReceiptBody({ onClose }: { onClose: () => void }) {
  const { state, summary, viewerId, nameOf } = useLoaded()
  const { firm, withProvisional, counts, pendingByCurrency, views } = summary
  const hasExpenses = state.expenses.length > 0
  const complete = hasExpenses && !summary.incomplete
  const [phase, setPhase] = useState<Phase>(() => (!hasExpenses || prefersReducedMotion() ? 'done' : 'print'))

  useEffect(() => {
    const next: Partial<Record<Phase, [Phase, number]>> = {
      print: ['bars', PRINT_MS],
      bars: [complete ? 'stamp' : 'done', BAR_MS + Math.max(0, state.members.length - 1) * BAR_STAGGER_MS + 80],
      stamp: ['done', STAMP_MS],
    }
    const step = next[phase]
    if (!step) return
    const t = setTimeout(() => setPhase(step[0]), step[1])
    return () => clearTimeout(t)
  }, [phase, complete, state.members.length])

  const skip = () => setPhase('done')
  const printing = phase !== 'done'

  const members = [...state.members].sort((a, b) => a.sortOrder - b.sortOrder)
  const bars = receiptBars(firm.members)
  const methods = methodBreakdown(views, state.wallets, false)
  const range = dateRange(state.expenses.map((e) => e.date))
  const msg = settlementMessage(firm, viewerId, nameOf)
  const msgProv = settlementMessage(withProvisional, viewerId, nameOf)
  const transfer = firm.transfer
  const pendingText = (Object.entries(pendingByCurrency) as [Currency, number][]).map(([c, v]) => formatMoney(v, c)).join('、')
  const msgColor = msg.kind === 'receive' ? 'text-receive' : msg.kind === 'pay' ? 'text-pay' : 'text-muted'

  return (
    <>
      <div className="safe-top flex shrink-0 items-center justify-between gap-2 pl-5 pr-2 pt-2 text-white">
        <D.Title className="flex min-w-0 items-center gap-2 text-[15px] font-bold">
          <ReceiptIcon className="h-4 w-4 shrink-0" aria-hidden />
          <span className="truncate">旅のレシート</span>
        </D.Title>
        <div className="flex shrink-0 items-center">
          {hasExpenses && printing && (
            <button
              type="button"
              onClick={skip}
              className="h-11 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold text-white/85 underline underline-offset-2 active:bg-white/10"
            >
              スキップ
            </button>
          )}
          <D.Close
            className="flex h-11 w-11 items-center justify-center rounded-full text-white/85 active:bg-white/10"
            aria-label="閉じる"
          >
            <X className="h-5 w-5" />
          </D.Close>
        </div>
      </div>

      {!hasExpenses ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-8 pb-24 text-center text-white">
          <ReceiptIcon className="h-8 w-8 text-white/60" aria-hidden />
          <p className="text-[17px] font-bold">まだ支出がありません</p>
          <p className="text-[13px] text-white/70">支出を登録すると、ここにレシートが出ます。</p>
        </div>
      ) : (
        <>
          <div className="rc-slot shrink-0" aria-hidden />
          <div className="rc-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 pb-[max(2.5rem,env(safe-area-inset-bottom))]">
            <div className="rc-paper" data-phase={phase} onClick={printing ? skip : undefined}>
              <div className="rc-teeth-top" aria-hidden />
              <div className="rc-body px-4 pb-2 pt-3 text-[14px] leading-snug">
                {/* 見出し */}
                <header className="text-center">
                  <p className="text-[12px] font-bold tracking-[0.3em] text-muted">旅のレシート</p>
                  <p className="mt-1 line-clamp-2 break-words text-[19px] font-bold leading-tight">{state.trip.name}</p>
                  {range && <p className="mt-1 whitespace-nowrap font-num text-[13px] tabular-nums text-muted">{formatReceiptRange(range)}</p>}
                  {!complete && (
                    <p className="mt-2 inline-block whitespace-nowrap rounded-md bg-warn-soft px-2 py-0.5 text-[12px] font-bold text-warn">
                      暫定
                    </p>
                  )}
                </header>

                <hr className="rc-rule my-3" />

                {/* 支払い方法別 */}
                <section aria-label="支払い方法別">
                  <Heading>支払い方法別</Heading>
                  {methods.length === 0 ? (
                    <p className="py-1 text-[13px] text-muted">円に換算できた支出はまだありません</p>
                  ) : (
                    methods.map((m) => <Row key={m.key} label={m.label} note={`${m.count}件`} amount={formatJpy(m.jpy)} />)
                  )}
                  <div className="mt-1.5 border-t-2 border-double border-ink/50 pt-1">
                    <Row strong label="合計" amount={formatJpy(firm.total)} />
                  </div>
                </section>

                <hr className="rc-rule my-3" />

                {/* 各人 */}
                <section aria-label="各人の支払いと負担" className="space-y-3">
                  <Heading>ひとりずつ</Heading>
                  {members.map((m, i) => {
                    const t = firm.members.find((x) => x.memberId === m.id)
                    const b = bars.find((x) => x.memberId === m.id)
                    if (!t || !b) return null
                    return (
                      <div key={m.id}>
                        <p className="truncate font-bold">{m.name}</p>
                        <Row label="支払った" amount={formatJpy(t.paid)} />
                        <Bar from={b.paidRatio} to={b.paidRatio} phase={phase} index={i} tone="bg-rail" />
                        <Row label="負担した" amount={formatJpy(t.owed)} />
                        {/* 負担の棒は、支払った長さから本来の長さへ動く。数字は最初から最終値 */}
                        <Bar from={b.paidRatio} to={b.owedRatio} phase={phase} index={i} tone="bg-ink/70" />
                      </div>
                    )
                  })}
                </section>

                <hr className="rc-rule my-3" />

                {/* 差額の移動 */}
                <section aria-label="差額の移動">
                  <Heading>差額の移動</Heading>
                  {transfer ? (
                    <>
                      <p className="sr-only">
                        {nameOf(transfer.from)}から{nameOf(transfer.to)}へ {formatJpy(transfer.amount)}
                      </p>
                      <div className="flex items-center gap-2 font-bold" aria-hidden>
                        <span className="min-w-0 max-w-[40%] truncate">{nameOf(transfer.from)}</span>
                        <span className="rc-arrow" />
                        <span className="min-w-0 max-w-[40%] truncate">{nameOf(transfer.to)}</span>
                      </div>
                      <p className="mt-1 text-right font-num text-[30px] font-bold leading-none tabular-nums">{formatJpy(transfer.amount)}</p>
                      <p className={cn('mt-1.5 text-right text-[13px] font-semibold', msgColor)}>{msg.text}</p>
                    </>
                  ) : (
                    <p className="py-1 font-bold">差額はありません</p>
                  )}
                </section>
              </div>

              {/* ミシン目 */}
              <div className="rc-body relative">
                <div className="rc-tear" aria-hidden>
                  <span />
                </div>
              </div>

              <div className="rc-body px-4 pb-3 pt-1 text-[14px] leading-snug">
                {complete ? (
                  <section aria-label="金額確定" className="flex flex-col items-center">
                    <div
                      className="rc-stamp my-2 whitespace-nowrap rounded-[6px] border-[3px] border-rail px-4 py-1 text-[22px] font-bold tracking-[0.25em] text-rail"
                      data-phase={phase}
                      style={{ boxShadow: 'inset 0 0 0 2px var(--rc-paper), inset 0 0 0 3.5px var(--color-rail)' }}
                    >
                      金額確定
                    </div>
                    <p className="sr-only">すべての支出の金額が確定しています</p>
                  </section>
                ) : (
                  <section aria-label="暫定の内訳" className="rounded-[8px] border border-dashed border-warn/60 bg-warn-soft/60 px-3 py-2.5">
                    <p className="text-[13px] font-bold text-warn">この金額は途中経過です</p>
                    <ul className="mt-1 space-y-0.5 text-[13px]">
                      {counts.provisional > 0 && (
                        <li>
                          請求待ち <span className="font-num tabular-nums">{counts.provisional}</span>件（含めると{' '}
                          <span className="whitespace-nowrap font-num font-semibold tabular-nums">
                            {msgProv.kind === 'none' ? '¥0' : formatJpy(msgProv.amount)}
                          </span>
                          ）
                        </li>
                      )}
                      {counts.pending > 0 && (
                        <li>
                          換算待ち <span className="font-num tabular-nums">{counts.pending}</span>件
                          {pendingText && <span className="break-words">（{pendingText}）</span>}は未反映
                        </li>
                      )}
                    </ul>
                    <Link href="/pending" onClick={onClose} className="mt-0.5 inline-flex min-h-11 items-center whitespace-nowrap font-bold text-rail underline">
                      未確定を確認する
                    </Link>
                  </section>
                )}

                <div className="rc-barcode mx-auto mt-3 w-[72%]" aria-hidden />
                <p className="mt-1.5 text-center text-[11px] font-bold tracking-[0.4em] text-muted">旅わり</p>

                {complete && (
                  <div className="relative mx-auto mt-2 h-[84px] w-[84px]" aria-hidden>
                    <span className="kot-frames-sleep block" style={spriteStyle('sleep', 0, 84)} />
                    <span className="rc-z right-0 top-2 text-[15px]">z</span>
                    <span className="rc-z right-3 top-0 text-[11px]" style={{ animationDelay: '900ms' }}>
                      z
                    </span>
                  </div>
                )}
              </div>
              <div className="rc-teeth-bottom" aria-hidden />
            </div>
          </div>
        </>
      )}
    </>
  )
}

/** Home の「旅のレシート」。全高のシートに、上の口から紙が送り出される */
export function ReceiptSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="motion-overlay fixed inset-0 z-40 bg-ink/50" />
        <D.Content
          aria-describedby={undefined}
          className="motion-sheet rc-sheet fixed inset-x-0 bottom-0 top-0 z-50 mx-auto flex w-full max-w-md flex-col overflow-hidden"
        >
          <ReceiptBody onClose={() => onOpenChange(false)} />
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
