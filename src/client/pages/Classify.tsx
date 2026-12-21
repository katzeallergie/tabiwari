import { Check, ChevronLeft, ChevronRight, MapPin, Pencil, Shapes, Tag, Tags, X, Zap } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { formatJpy, formatMoney } from '@shared/money'
import { AreaChips, CategoryChips, CategoryMark, TagPicker } from '@/components/ClassifyPickers'
import { EmptyState, PageHeader, Segmented, StatusBadge } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Sheet } from '@/components/ui/dialog'
import { ApiError, type ClassifyRequest } from '@/lib/api'
import {
  dayState,
  filterViews,
  groupByDate,
  isUnclassified,
  removeIds,
  restrictTo,
  runInChunks,
  selectionTotal,
  tagCounts,
  toggleDay,
  toggleId,
} from '@/lib/classifySelect'
import { classifyOrigin } from '@/lib/navOrigin'
import { clearReturnTo, setReturnTo } from '@/lib/reportView'
import { useLoaded } from '@/lib/store'
import { showToast } from '@/lib/toast'
import { cn, formatDayLong } from '@/lib/utils'
import '../classify.css'

/** 編集画面へ行って戻っても選択と絞り込みを残す（画面の外に持つ） */
const kept = { sel: new Set<string>(), unclassifiedOnly: false }

type SheetKind = 'area' | 'category' | 'tagAdd' | 'tagRemove'
type Patch = Omit<ClassifyRequest, 'ids'>

export function BackLink({ label = '戻る' }: { label?: string }) {
  const [, navigate] = useLocation()
  return (
    <button
      type="button"
      onClick={() => navigate(classifyOrigin())}
      className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink active:bg-subtle"
      aria-label={label}
    >
      <ChevronLeft className="h-6 w-6" />
    </button>
  )
}

export function ClassifyPage() {
  const { state, summary, classification } = useLoaded()
  const [sel, setSel] = useState<Set<string>>(() => new Set(kept.sel))
  const [unclassifiedOnly, setUnclassifiedOnly] = useState(kept.unclassifiedOnly)
  const [sheet, setSheet] = useState<{ kind: SheetKind; nonce: number } | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const busyRef = useRef(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => clearReturnTo(), [])
  useEffect(() => {
    kept.sel = sel
    kept.unclassifiedOnly = unclassifiedOnly
  }, [sel, unclassifiedOnly])

  const areaById = useMemo(() => new Map(state.areas.map((a) => [a.id, a])), [state.areas])
  const categoryById = useMemo(() => new Map(state.categories.map((c) => [c.id, c])), [state.categories])
  const visible = useMemo(() => filterViews(summary.views, unclassifiedOnly), [summary.views, unclassifiedOnly])
  const groups = useMemo(() => groupByDate(visible), [visible])
  // 見えている支出だけが操作の対象（絞り込みで隠れたものや、削除された支出は含めない）
  const effective = useMemo(() => restrictTo(sel, visible.map((v) => v.expense.id)), [sel, visible])
  const total = useMemo(() => selectionTotal(summary.views, effective), [summary.views, effective])
  const unclassifiedCount = useMemo(() => state.expenses.filter(isUnclassified).length, [state.expenses])
  const noCategoryCount = useMemo(() => state.expenses.filter((e) => e.categoryId === null).length, [state.expenses])

  function openSheet(kind: SheetKind) {
    setSheet((s) => ({ kind, nonce: (s?.nonce ?? 0) + 1 }))
    setSheetOpen(true)
  }

  /** 選択中をまとめて更新する。成功なら null、失敗ならメッセージ（選択は未反映分だけ残す） */
  async function apply(patch: Patch, done: string): Promise<string | null> {
    if (busyRef.current || effective.size === 0) return null
    busyRef.current = true
    setBusy(true)
    try {
      const ids = [...effective]
      const r = await runInChunks(ids, (part) => classification.classify({ ids: part, ...patch }))
      setSel((s) => removeIds(s, r.done))
      if (r.error === null) {
        showToast(`${r.done.length}件${done}`)
        return null
      }
      const reason = r.error instanceof ApiError ? r.error.message : '通信に失敗しました'
      return r.done.length > 0
        ? `${r.done.length}件は反映済みです。残り${r.failed.length}件が失敗しました（${reason}）。選択は残してあります。`
        : `${reason}。選択は残してあるので、もう一度お試しください。`
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const empty = state.expenses.length === 0

  return (
    <>
      <PageHeader
        title="一括編集"
        back={<BackLink />}
        right={
          effective.size > 0 ? (
            <button type="button" onClick={() => setSel(new Set())} className="flex h-11 items-center whitespace-nowrap px-2 text-sm font-semibold text-rail">
              選択を解除
            </button>
          ) : undefined
        }
      />
      <main className={cn('mx-auto max-w-md space-y-4 px-4 pt-1', effective.size > 0 ? 'pb-44' : 'pb-12')}>
        {empty ? (
          <EmptyState title="まだ支出がありません" hint="支出を登録すると、ここでまとめて分類できます。" />
        ) : (
          <>
            <Link
              href="/classify/flow"
              className="relative flex min-h-16 items-center gap-3 overflow-hidden rounded-[14px] border border-line bg-surface py-2 pl-6 pr-3 active:bg-paper"
            >
              <span className="absolute inset-y-0 left-0 w-1.5 bg-ticket" aria-hidden />
              <Zap className="h-5 w-5 shrink-0 text-rail" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-bold">連続で分類する</span>
                <span className="block text-[13px] text-muted">
                  {noCategoryCount > 0 ? `カテゴリ未設定 ${noCategoryCount}件を1件ずつ` : 'カテゴリ未設定の支出はありません'}
                </span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-muted" aria-hidden />
            </Link>

            <Segmented
              value={unclassifiedOnly ? 'un' : 'all'}
              onChange={(v) => setUnclassifiedOnly(v === 'un')}
              options={[
                { value: 'all', label: `すべて ${state.expenses.length}` },
                { value: 'un', label: `未分類のみ ${unclassifiedCount}` },
              ]}
            />

            {groups.length === 0 ? (
              <EmptyState title="未分類の支出はありません" hint="すべての支出にエリアとカテゴリが付いています。" />
            ) : (
              groups.map((g) => {
                const ids = g.items.map((v) => v.expense.id)
                const ds = dayState(effective, ids)
                return (
                  <section key={g.date} aria-label={formatDayLong(g.date)}>
                    <div className="mb-1 flex items-center justify-between gap-2 pl-1">
                      <h3 className="min-w-0 truncate font-num text-[13px] font-semibold text-muted">
                        {formatDayLong(g.date)} <span className="tabular-nums">{g.items.length}件</span>
                      </h3>
                      <button
                        type="button"
                        aria-pressed={ds === 'all'}
                        onClick={() => setSel((s) => toggleDay(s, ids))}
                        className="flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-[13px] font-bold text-rail active:bg-rail-soft"
                      >
                        {ds === 'all' ? 'この日を解除' : 'この日を全選択'}
                      </button>
                    </div>
                    <ul className="divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface">
                      {g.items.map(({ expense: e, conv }) => {
                        const on = effective.has(e.id)
                        const area = e.areaId ? areaById.get(e.areaId) : null
                        const flag = area ? (area.kind === 'city' ? areaById.get(area.parentId ?? '')?.flag : area.flag) : null
                        const cat = e.categoryId ? categoryById.get(e.categoryId) : null
                        return (
                          <li key={e.id} className={cn('flex items-stretch', on && 'bg-rail-soft/60')}>
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={on}
                              onClick={() => setSel((s) => toggleId(s, e.id))}
                              className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2.5 pl-3 pr-1 text-left active:bg-paper"
                            >
                              <span
                                aria-hidden
                                className={cn(
                                  'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition',
                                  on ? 'border-rail bg-rail text-white' : 'border-line bg-surface',
                                )}
                              >
                                {on && <Check className="h-4 w-4" strokeWidth={3} />}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className={cn('block truncate text-[15px] font-semibold', !e.title && 'text-muted')}>{e.title || '名称なし'}</span>
                                <span className="mt-0.5 flex items-center gap-x-2 overflow-hidden whitespace-nowrap text-[12px] leading-4">
                                  {area ? (
                                    <span className="min-w-0 truncate text-muted">
                                      {flag} {area.name}
                                    </span>
                                  ) : (
                                    <span className="shrink-0 font-semibold text-warn">エリア未設定</span>
                                  )}
                                  {cat ? (
                                    <span className="flex min-w-0 items-center gap-1 text-muted">
                                      <CategoryMark category={cat} />
                                      <span className="truncate">{cat.name}</span>
                                    </span>
                                  ) : (
                                    <span className="shrink-0 font-semibold text-warn">カテゴリ未設定</span>
                                  )}
                                </span>
                              </span>
                              <span className="shrink-0 text-right">
                                <span className="block whitespace-nowrap font-num text-[15px] font-semibold tabular-nums">{formatMoney(e.amount, e.currency)}</span>
                                {e.currency !== 'JPY' && (
                                  <span className="flex items-center justify-end gap-1 whitespace-nowrap font-num text-[12px] tabular-nums text-muted">
                                    {conv.jpy === null ? '—' : `${conv.status === 'confirmed' ? '' : '≒'}${formatJpy(conv.jpy)}`}
                                    <StatusBadge status={conv.status} />
                                  </span>
                                )}
                              </span>
                            </button>
                            <Link
                              href={`/expense/${e.id}`}
                              onClick={() => setReturnTo('/classify')}
                              aria-label={`${e.title || '名称なし'}を編集`}
                              className="flex w-11 shrink-0 items-center justify-center text-muted active:bg-paper"
                            >
                              <Pencil className="h-4 w-4" />
                            </Link>
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                )
              })
            )}
          </>
        )}
      </main>

      {effective.size > 0 && (
        <div className="bar-in safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface shadow-[0_-6px_16px_rgba(23,32,29,0.10)]">
          <div className="mx-auto max-w-md px-4 pb-3 pt-2.5">
            <p className="mb-2 flex items-baseline justify-between gap-3" aria-live="polite">
              <span className="whitespace-nowrap text-[15px] font-bold">
                <span className="font-num text-xl tabular-nums">{total.count}</span>件を選択中
              </span>
              <span className="min-w-0 truncate text-right font-num text-[15px] font-semibold tabular-nums">
                {total.approximate ? '≒' : ''}
                {formatJpy(total.jpy)}
                {total.unconverted > 0 && <span className="ml-1 font-sans text-[12px] font-normal text-muted">（換算待ち{total.unconverted}件除く）</span>}
              </span>
            </p>
            <div className="grid grid-cols-4 gap-2">
              {(
                [
                  ['area', 'エリア', MapPin],
                  ['category', 'カテゴリ', Shapes],
                  ['tagAdd', 'タグ追加', Tag],
                  ['tagRemove', 'タグ解除', Tags],
                ] as const
              ).map(([kind, label, Icon]) => (
                <button
                  key={kind}
                  type="button"
                  disabled={busy}
                  onClick={() => openSheet(kind)}
                  className="flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-[10px] bg-rail px-1 text-[12px] font-bold text-white active:bg-rail-dark disabled:opacity-50"
                >
                  <Icon className="h-5 w-5" aria-hidden />
                  <span className="whitespace-nowrap">{label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {sheet && (
        <ActionSheets
          key={sheet.nonce}
          kind={sheet.kind}
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          count={effective.size}
          selectedTagCounts={tagCounts(state.expenses, effective)}
          apply={apply}
        />
      )}
    </>
  )
}

function ActionSheets({
  kind,
  open,
  onClose,
  count,
  selectedTagCounts,
  apply,
}: {
  kind: SheetKind
  open: boolean
  onClose: () => void
  count: number
  selectedTagCounts: Map<string, number>
  apply: (patch: Patch, done: string) => Promise<string | null>
}) {
  const { state } = useLoaded()
  const [areaId, setAreaId] = useState<string | null>(null)
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [addTags, setAddTags] = useState<string[]>([])
  const [removeTags, setRemoveTags] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  // 反映中に選択件数が減っても、シートの見出しは開いた時点の件数のまま
  const [shownCount] = useState(count)

  async function run(patch: Patch, done: string) {
    if (working) return
    setWorking(true)
    setError(null)
    const err = await apply(patch, done)
    setWorking(false)
    if (err) setError(err)
    else onClose()
  }

  const areaName = state.areas.find((a) => a.id === areaId)?.name
  const catName = state.categories.find((c) => c.id === categoryId)?.name
  const removable = state.tags.filter((t) => selectedTagCounts.has(t.id))

  const titles: Record<SheetKind, string> = {
    area: `${shownCount}件のエリアを変更`,
    category: `${shownCount}件のカテゴリを設定`,
    tagAdd: `${shownCount}件にタグを追加`,
    tagRemove: `${shownCount}件からタグを解除`,
  }

  let footer
  if (kind === 'area') {
    footer = (
      <div className="grid grid-cols-[auto_1fr] gap-2">
        <Button variant="outline" disabled={working} onClick={() => void run({ areaId: null }, 'のエリアを解除しました')}>
          解除
        </Button>
        <Button disabled={working || !areaId} onClick={() => void run({ areaId }, `のエリアを${areaName ?? ''}にしました`)} className="min-w-0">
          <span className="truncate">{areaId ? `${areaName}に設定` : 'エリアを選んでください'}</span>
        </Button>
      </div>
    )
  } else if (kind === 'category') {
    footer = (
      <Button
        disabled={working || !categoryId}
        onClick={() => void run({ categoryId: categoryId! }, `のカテゴリを${catName ?? ''}にしました`)}
        className="w-full"
      >
        <span className="truncate">{categoryId ? `${catName}に設定` : 'カテゴリを選んでください'}</span>
      </Button>
    )
  } else if (kind === 'tagAdd') {
    footer = (
      <Button disabled={working || addTags.length === 0} onClick={() => void run({ addTagIds: addTags }, 'にタグを追加しました')} className="w-full">
        {addTags.length > 0 ? `${addTags.length}個のタグを追加` : 'タグを選んでください'}
      </Button>
    )
  } else {
    footer = (
      <Button
        variant="destructive"
        disabled={working || removeTags.length === 0}
        onClick={() => void run({ removeTagIds: removeTags }, 'からタグを解除しました')}
        className="w-full"
      >
        {removeTags.length > 0 ? `${removeTags.length}個のタグを解除` : 'タグを選んでください'}
      </Button>
    )
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (!o && !working) onClose()
      }}
      title={titles[kind]}
      footer={
        <div>
          {error && (
            <p role="alert" className="mb-2 text-sm text-pay">
              {error}
            </p>
          )}
          {footer}
        </div>
      }
    >
      <div className="space-y-3 pb-2">
        {kind === 'area' && (
          <>
            <p className="text-[13px] text-muted">選んだ支出のエリアだけを変えます。カテゴリやタグはそのままです。</p>
            <AreaChips value={areaId} onChange={setAreaId} clearable={false} />
          </>
        )}
        {kind === 'category' && (
          <>
            <p className="text-[13px] text-muted">選んだ支出のカテゴリだけを変えます。</p>
            <CategoryChips value={categoryId} onChange={setCategoryId} />
          </>
        )}
        {kind === 'tagAdd' && (
          <>
            <p className="text-[13px] text-muted">すでに付いているタグはそのまま残り、ここで選んだタグが加わります。</p>
            <TagPicker value={addTags} onChange={setAddTags} />
          </>
        )}
        {kind === 'tagRemove' &&
          (removable.length === 0 ? (
            <p className="py-4 text-center text-[15px] text-muted">選んだ支出にはタグが付いていません。</p>
          ) : (
            <>
              <p className="text-[13px] text-muted">選んだ支出に付いているタグです。外したいものを選んでください。</p>
              <div className="flex flex-wrap gap-2">
                {removable.map((t) => {
                  const on = removeTags.includes(t.id)
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setRemoveTags((l) => (on ? l.filter((x) => x !== t.id) : [...l, t.id]))}
                      className={cn(
                        'inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border px-3.5 text-[15px] font-semibold transition',
                        on ? 'border-pay bg-pay text-white' : 'border-line bg-surface text-ink active:bg-subtle',
                      )}
                    >
                      <span className="truncate">
                        {t.emoji ? `${t.emoji} ` : '#'}
                        {t.name}
                      </span>
                      <span className={cn('font-num text-[13px] tabular-nums', on ? 'text-white/80' : 'text-muted')}>{selectedTagCounts.get(t.id)}</span>
                      {on && <X className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  )
                })}
              </div>
            </>
          ))}
      </div>
    </Sheet>
  )
}
