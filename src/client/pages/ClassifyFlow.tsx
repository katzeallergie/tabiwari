import { ChevronLeft, SkipForward, Undo2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'wouter'
import { formatJpy, formatMoney } from '@shared/money'
import { AreaChips, CategoryChips } from '@/components/ClassifyPickers'
import { CategoryCreateSheet } from '@/components/CategorySheet'
import { KotSprite, preloadSprite } from '@/components/KotSprite'
import { KotStage } from '@/components/KotStage'
import { KotTicket } from '@/components/KotTicket'
import { StatusBadge } from '@/components/common'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import {
  applied,
  assignedCount,
  back,
  buildFlowQueue,
  canBack,
  currentId,
  initFlow,
  isFinished,
  progress,
  remainingSkipped,
  skip,
  type FlowState,
} from '@/lib/classifyFlow'
import { CHEER_ID } from '@/lib/kotChoreo'
import { prefersReducedMotion } from '@/lib/motion'
import { classifyOrigin } from '@/lib/navOrigin'
import { prefs } from '@/lib/prefs'
import { useLoaded } from '@/lib/store'
import { cn, formatDayLong } from '@/lib/utils'
import '../classify.css'

const FLIP_GUARD_MS = 250

export function ClassifyFlowPage() {
  const { state, summary, classification } = useLoaded()
  const [, navigate] = useLocation()
  // 開始時点の「カテゴリ未設定」を固定して回す（分類しても順番がずれない）
  const [flow, setFlow] = useState<FlowState>(() => initFlow(buildFlowQueue(state.expenses)))
  // 「スキップ分をもう一度」で回し直す前に付けた件数（結果の合計表示用）
  const [carried, setCarried] = useState(0)
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [changingArea, setChangingArea] = useState(false)
  const [creating, setCreating] = useState(false)
  const lock = useRef(false)
  // 切符をめくった直後の誤連打（同じ位置をもう一度叩いて次の支出に付いてしまう）を防ぐ短い不感時間
  const coolUntil = useRef(0)
  const cooling = () => Date.now() < coolUntil.current

  const activeCategories = state.categories.filter((c) => !c.archivedAt)
  const id = currentId(flow)
  const view = id ? summary.views.find((v) => v.expense.id === id) : undefined
  const exit = () => navigate(classifyOrigin())

  async function save(patch: { categoryId: string } | { areaId: string | null }, onOk: () => void) {
    if (lock.current || !id) return
    lock.current = true
    setSaving(true)
    setError(null)
    try {
      await classification.classify({ ids: [id], ...patch })
      onOk()
    } catch (e) {
      setError(`${e instanceof ApiError ? e.message : '通信に失敗しました'}。もう一度タップすると再試行します`)
    } finally {
      lock.current = false
      setSaving(false)
    }
  }

  function chooseCategory(categoryId: string) {
    if (!id || lock.current || cooling()) return
    const next = () => {
      coolUntil.current = Date.now() + FLIP_GUARD_MS
      setDir('fwd')
      setFlow((f) => applied(f, id, categoryId))
      setChangingArea(false)
    }
    // 戻って来て同じカテゴリを選んだだけなら、保存せず次へ
    if (view?.expense.categoryId === categoryId) next()
    else void save({ categoryId }, next)
  }

  function chooseArea(areaId: string | null) {
    void save({ areaId }, () => setChangingArea(false))
  }

  function doSkip() {
    if (lock.current || cooling()) return
    coolUntil.current = Date.now() + FLIP_GUARD_MS
    setDir('fwd')
    setError(null)
    setChangingArea(false)
    setFlow(skip)
  }
  function doBack() {
    if (lock.current || cooling()) return
    coolUntil.current = Date.now() + FLIP_GUARD_MS
    setDir('back')
    setError(null)
    setChangingArea(false)
    setFlow(back)
  }

  if (activeCategories.length === 0 && !isFinished(flow)) {
    return (
      <Shell onExit={exit}>
        <div className="mx-auto flex max-w-md flex-col items-center px-4 pt-16 text-center">
          <KotSprite sprite="peek" size={96} />
          <h2 className="mt-3 text-lg font-bold">まずカテゴリを作りましょう</h2>
          <p className="mt-1 text-[14px] text-muted">食費・交通費など、好きな分け方で作れます。作ったあと、そのまま連続分類を始められます。</p>
          <Button className="mt-6 w-full" onClick={() => setCreating(true)}>
            カテゴリを作る
          </Button>
        </div>
        <CategoryCreateSheet open={creating} onClose={() => setCreating(false)} onCreated={() => setCreating(false)} />
      </Shell>
    )
  }

  if (flow.queue.length === 0) {
    return (
      <Shell onExit={exit}>
        <Finished variant="none" assigned={0} skipped={[]} onRetry={() => undefined} />
      </Shell>
    )
  }

  if (isFinished(flow) || !view) {
    const skippedLeft = remainingSkipped(flow).filter((sid) => summary.views.find((v) => v.expense.id === sid)?.expense.categoryId === null)
    return (
      <Shell onExit={exit}>
        <Finished
          variant={skippedLeft.length === 0 ? 'all' : 'partial'}
          assigned={carried + assignedCount(flow)}
          skipped={skippedLeft}
          onRetry={() => {
            setDir('fwd')
            setCarried((c) => c + assignedCount(flow))
            setFlow(initFlow(skippedLeft))
          }}
        />
      </Shell>
    )
  }

  const { expense: e, conv } = view
  const { n, total } = progress(flow)
  const area = e.areaId ? state.areas.find((a) => a.id === e.areaId) : null
  const areaFlag = area ? (area.kind === 'city' ? state.areas.find((a) => a.id === area.parentId)?.flag : area.flag) : null
  const showAreaPicker = !area || changingArea

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="safe-top sticky top-0 z-30 bg-paper">
        <div className="mx-auto flex h-14 max-w-md items-center gap-2 px-4">
          <button
            type="button"
            onClick={exit}
            className="-ml-2 flex h-11 items-center gap-1 rounded-full px-2 text-[15px] font-semibold text-muted active:bg-subtle"
            aria-label="終了して戻る"
          >
            <X className="h-5 w-5" />
            終了
          </button>
          <p className="min-w-0 flex-1 text-center font-num text-lg font-bold tabular-nums" aria-live="polite">
            {n} <span className="text-muted">/ {total}</span>
          </p>
          <span className="w-16" aria-hidden />
        </div>
        <div className="flow-progress mx-auto h-1.5 max-w-md px-4" aria-hidden>
          <div className="h-full overflow-hidden rounded-full bg-subtle">
            <span className="block h-full rounded-full bg-rail" style={{ width: `${((n - 1) / total) * 100}%` }} />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-md flex-1 px-4 pt-4">
        <div key={flow.pos} className={dir === 'fwd' ? 'flow-in-fwd' : 'flow-in-back'}>
          <section aria-label="この支出" className="relative overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_6px_16px_rgba(23,32,29,0.10)]">
            <span className="absolute inset-y-0 left-0 w-1.5 bg-ticket" aria-hidden />
            <div className="py-4 pl-7 pr-5">
              <p className="font-num text-[13px] font-semibold text-muted">{formatDayLong(e.date)}</p>
              <p className={cn('mt-1 truncate text-lg font-bold', !e.title && 'text-muted')}>{e.title || '名称なし'}</p>
              <p className="mt-2 break-words font-num text-[40px] font-bold leading-none tabular-nums">{formatMoney(e.amount, e.currency)}</p>
              {e.currency !== 'JPY' && (
                <p className="mt-1.5 flex items-center gap-2 font-num text-[15px] tabular-nums text-muted">
                  {conv.jpy === null ? '円換算 —' : `${conv.status === 'confirmed' ? '' : '≒'}${formatJpy(conv.jpy)}`}
                  <StatusBadge status={conv.status} />
                </p>
              )}
            </div>
            <div className="ticket-perforation" aria-hidden>
              <span />
            </div>
            <div className="py-3 pl-7 pr-4">
              <p className="mb-1.5 text-[13px] font-semibold text-muted">エリア</p>
              {showAreaPicker ? (
                <AreaChips value={e.areaId} onChange={(a) => chooseArea(a)} clearable={false} />
              ) : (
                <div className="flex items-center gap-2">
                  <span className="inline-flex min-h-11 min-w-0 items-center gap-1.5 rounded-full bg-rail-soft px-3.5 text-[15px] font-semibold text-rail">
                    {areaFlag && <span aria-hidden>{areaFlag}</span>}
                    <span className="truncate">{area?.name}</span>
                  </span>
                  <button type="button" onClick={() => setChangingArea(true)} className="min-h-11 whitespace-nowrap px-2 text-[13px] font-bold text-rail">
                    変更
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>

      <div className="safe-bottom sticky bottom-0 z-20 mt-4 rounded-t-[20px] border-t border-line bg-surface shadow-[0_-6px_16px_rgba(23,32,29,0.10)]">
        <div className="mx-auto max-w-md px-4 pb-3 pt-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-muted">カテゴリをタップで保存して次へ</p>
            {saving && <span className="text-[12px] text-muted">保存中…</span>}
          </div>
          {error && (
            <p role="alert" className="mb-2 rounded-[10px] bg-pay-soft px-3 py-2 text-[13px] font-semibold text-pay">
              {error}
            </p>
          )}
          <div className="max-h-[34dvh] overflow-y-auto overscroll-contain">
            <CategoryChips value={e.categoryId} onChange={chooseCategory} />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button variant="outline" disabled={!canBack(flow)} onClick={doBack}>
              <Undo2 className="h-4 w-4" />
              1件戻る
            </Button>
            <Button variant="secondary" onClick={doSkip}>
              スキップ
              <SkipForward className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

function Shell({ children, onExit }: { children: ReactNode; onExit: () => void }) {
  return (
    <div className="min-h-dvh">
      <header className="safe-top sticky top-0 z-30 bg-paper">
        <div className="mx-auto flex h-14 max-w-md items-center gap-2 px-4">
          <button type="button" onClick={onExit} className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full active:bg-subtle" aria-label="戻る">
            <ChevronLeft className="h-6 w-6" />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-xl font-bold">連続で分類</h1>
        </div>
      </header>
      {children}
    </div>
  )
}

function Finished({ variant, assigned, skipped, onRetry }: { variant: 'all' | 'partial' | 'none'; assigned: number; skipped: string[]; onRetry: () => void }) {
  const play = variant === 'all' && prefs.getKotPlay()
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!play) return
    let alive = true
    void preloadSprite('jump', 2500).then((ok) => {
      if (alive && ok) setReady(true)
    })
    return () => {
      alive = false
    }
  }, [play])
  const stage = useMemo(() => (play && ready ? <KotStage effectId={CHEER_ID} reduced={prefersReducedMotion()} /> : undefined), [play, ready])

  return (
    <main className={cn('mx-auto max-w-md px-4', variant === 'all' ? 'pt-24' : 'pt-6')}>
      {variant === 'none' ? (
        <div className="flex flex-col items-center py-10 text-center">
          <KotSprite sprite="idle" size={96} />
          <h2 className="mt-3 text-lg font-bold">カテゴリ未設定の支出はありません</h2>
          <p className="mt-1 text-[14px] text-muted">すべての支出にカテゴリが付いています。</p>
        </div>
      ) : (
        <KotTicket motion="in" stage={stage}>
          <p className="truncate text-[17px] font-bold leading-snug">{variant === 'all' ? '分類が終わりました' : 'ここまで終わりました'}</p>
          <p className="mt-0.5 text-[13px] text-muted">
            {assigned}件にカテゴリを付けました{skipped.length > 0 ? `（スキップ${skipped.length}件）` : ''}
          </p>
        </KotTicket>
      )}
      <div className="mt-6 space-y-2">
        {skipped.length > 0 && (
          <Button variant="outline" className="w-full" onClick={onRetry}>
            スキップした{skipped.length}件をもう一度
          </Button>
        )}
        <Button asChild className="w-full">
          <Link href="/report">レポートを見る</Link>
        </Button>
        <Button asChild variant="secondary" className="w-full">
          <Link href="/classify">一括編集へ</Link>
        </Button>
      </div>
    </main>
  )
}
