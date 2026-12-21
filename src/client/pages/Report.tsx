import { ChevronDown, ChevronRight, Check, SlidersHorizontal, WifiOff, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'wouter'
import { STATUS_LABEL } from '@shared/calc'
import { formatJpy, formatMoney, type Currency } from '@shared/money'
import { buildReport, isFilterActive, UNCLASSIFIED, type AreaRow, type Report, type ReportFilter } from '@shared/report'
import { EmptyState, PageHeader, StatusBadge } from '@/components/common'
import { Donut, DayBars, NEUTRAL_COLOR, categoryColor, pct } from '@/components/report/Charts'
import { FilterSheet } from '@/components/report/FilterSheet'
import { useStore } from '@/lib/store'
import { useTweenedNumber } from '@/lib/useTweenedNumber'
import {
  LIST_PAGE,
  clearReturnTo,
  filterChips,
  loadView,
  saveView,
  setReturnTo,
  toggleDay,
  toggleValue,
  type AreaMode,
  type ListKey,
  type ReportView,
} from '@/lib/reportView'
import { cn, formatDay, formatDayLong, localDateString, methodLabel } from '@/lib/utils'

function useOnline(): boolean {
  const [on, setOn] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  useEffect(() => {
    const u = () => setOn(true)
    const d = () => setOn(false)
    window.addEventListener('online', u)
    window.addEventListener('offline', d)
    return () => {
      window.removeEventListener('online', u)
      window.removeEventListener('offline', d)
    }
  }, [])
  return on
}

function Section({ title, aside, children, id }: { title: string; aside?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section id={id} aria-label={title} className="scroll-mt-16 rounded-[14px] border border-line bg-surface p-4">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-bold">{title}</h2>
        {aside && <div className="min-w-0 text-[13px] text-muted">{aside}</div>}
      </div>
      {children}
    </section>
  )
}

const num = 'font-num tabular-nums'

/** 集計行の共通レイアウト: 色・名前・金額・棒・比率と件数。タップで絞り込み */
function BarRow({
  lead,
  name,
  sub,
  amount,
  share,
  count,
  color,
  selected,
  onClick,
  indent,
  trailing,
}: {
  lead?: ReactNode
  name: string
  sub?: string
  amount: number
  share: number
  count: number
  color: string
  selected: boolean
  onClick: () => void
  indent?: boolean
  trailing?: ReactNode
}) {
  return (
    <div className={cn('flex items-stretch rounded-[10px]', selected && 'bg-rail-soft', indent && 'ml-5')}>
      <button type="button" aria-pressed={selected} onClick={onClick} className="min-h-12 min-w-0 flex-1 rounded-[10px] px-2 py-1.5 text-left active:bg-subtle">
        <span className="flex items-baseline gap-2">
          {lead}
          <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">
            {name}
            {sub && <span className="ml-1.5 text-[12px] font-medium text-muted">{sub}</span>}
          </span>
          <span className={cn('shrink-0 whitespace-nowrap text-[15px] font-semibold', num)}>{formatJpy(amount)}</span>
        </span>
        <span className="mt-1 flex items-center gap-2">
          <span className="hbar block h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-subtle">
            <span className="block h-full rounded-full" style={{ width: `${Math.max(share * 100, amount > 0 ? 1.5 : 0)}%`, background: color }} />
          </span>
          <span className={cn('w-[5.2rem] shrink-0 whitespace-nowrap text-right text-[12px] text-muted', num)}>
            {pct(share)}・{count}件
          </span>
        </span>
      </button>
      {trailing}
    </div>
  )
}

function Dot({ color }: { color: string }) {
  return <span className="h-3 w-3 shrink-0 self-center rounded-full" style={{ background: color }} aria-hidden />
}

function areaColor(r: Pick<AreaRow, 'kind'>): string {
  return r.kind === 'none' ? NEUTRAL_COLOR : r.kind === 'common' ? 'var(--color-ticket)' : 'var(--color-rail)'
}

export function ReportPage() {
  const { state, viewerId, loading, loadError, refresh } = useStore()
  const online = useOnline()
  const [view, setView] = useState<ReportView>(() => loadView())
  const [filterOpen, setFilterOpen] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [shownCount, setShownCount] = useState(LIST_PAGE)

  useEffect(() => saveView(view), [view])
  // 編集画面から戻る先の記憶は、レポートに来た時点で役目を終える（行をタップするたびに付け直す）
  useEffect(() => clearReturnTo(), [])

  const members = useMemo(() => [...(state?.members ?? [])].sort((a, b) => a.sortOrder - b.sortOrder), [state?.members])
  // 保存された表示対象が今のメンバーに無ければ「ふたり」に戻す
  const viewpoint = view.viewpoint === 'both' || members.some((m) => m.id === view.viewpoint) ? view.viewpoint : 'both'
  const filter = view.filter

  const report: Report | null = useMemo(
    () => (state ? buildReport(state, { viewpoint, filter, today: localDateString() }) : null),
    [state, viewpoint, filter],
  )

  const set = (patch: Partial<ReportView>) => {
    setView((v) => ({ ...v, ...patch }))
    setShownCount(LIST_PAGE)
  }
  const setFilter = (f: ReportFilter) => set({ filter: f })
  const tog = (k: ListKey, v: string) => setFilter(toggleValue(filter, k, v))

  const shown = useTweenedNumber(report?.summary.shown ?? 0, viewpoint)

  if (!state || !report) return null
  const viewer = members.find((m) => m.id === viewerId)
  const other = members.find((m) => m.id !== viewerId)
  const ordered = viewer && other ? [viewer, other] : members
  const active = isFilterActive(filter)
  const chips = filterChips(filter, { areas: state.areas, categories: state.categories, tags: state.tags, members })
  const { summary: sm, unsettled, classification } = report
  const nameOfMember = (id: string) => members.find((m) => m.id === id)?.name ?? ''
  const heroLabel = viewpoint === 'both' ? 'ふたりの合計' : `${nameOfMember(viewpoint)}の負担額`
  const hasExpenses = state.expenses.length > 0
  const offlineNote = !online || !!loadError

  const basisText =
    sm.basis.kind === 'none'
      ? '支出がまだありません'
      : `${sm.basis.kind === 'trip' ? '旅行期間' : '支出のある期間'} ${formatDay(sm.basis.startDate!)}〜${formatDay(sm.basis.endDate!)}（${sm.basis.days}日）の平均`

  const singleDay = filter.dateFrom && filter.dateFrom === filter.dateTo ? filter.dateFrom : null
  const catSelected = (id: string | null) => (filter.categoryIds ?? []).includes(id ?? UNCLASSIFIED)
  const areaKeyList: ListKey = view.areaMode === 'country' ? 'countryIds' : 'cityIds'
  const areaSelected = (key: string, list: ListKey) => ((filter[list] ?? []) as string[]).includes(key)
  const unclassifiedCat = classification.total - classification.categoryClassified
  const unclassifiedArea = classification.total - classification.areaClassified
  const allClassified = classification.total > 0 && unclassifiedCat === 0 && unclassifiedArea === 0

  // 対象の支出（日付ごと）
  const listItems = report.items
  const visibleItems = listItems.slice(0, shownCount)
  const groups: { date: string; items: typeof visibleItems }[] = []
  for (const it of visibleItems) {
    const last = groups[groups.length - 1]
    if (last && last.date === it.expense.date) last.items.push(it)
    else groups.push({ date: it.expense.date, items: [it] })
  }
  const areaNameOf = (id: string | null) => (id ? (state.areas.find((x) => x.id === id)?.name ?? null) : null)
  const jumpToList = () => document.getElementById('report-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  const areaRows: (AreaRow & { cities?: AreaRow[] })[] = view.areaMode === 'country' ? report.byCountry : report.byCity

  return (
    <>
      <PageHeader
        title="レポート"
        right={
          <button
            type="button"
            onClick={() => setFilterOpen(true)}
            aria-label={`絞り込み${chips.length ? `（${chips.length}件選択中）` : ''}`}
            className={cn(
              'relative -mr-1 flex h-11 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-sm font-semibold',
              active ? 'bg-rail text-white' : 'bg-rail-soft text-rail',
            )}
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden />
            絞り込み
            {chips.length > 0 && <span className={cn('rounded-full bg-white px-1.5 text-[12px] leading-5 text-rail', num)}>{chips.length}</span>}
          </button>
        }
      />
      <main className="mx-auto max-w-md space-y-4 px-4 pb-28 pt-1">
        {offlineNote && (
          <div className="flex items-start gap-2 rounded-[12px] bg-warn-soft px-3 py-2.5 text-[13px] text-warn" role="status">
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1">
              {!online ? 'オフラインです。' : '最新の情報を取得できませんでした。'}端末に保存されているデータで表示しています。
            </p>
            {online && (
              <button type="button" onClick={() => void refresh()} className="-my-2 h-11 shrink-0 whitespace-nowrap font-bold underline">
                再試行
              </button>
            )}
          </div>
        )}

        {/* 表示対象 */}
        <div
          hidden={!hasExpenses}
          className="grid gap-1 rounded-[12px] bg-subtle p-1 [&[hidden]]:hidden"
          style={{ gridTemplateColumns: `repeat(${ordered.length + 1}, minmax(0, 1fr))` }}
          role="radiogroup"
          aria-label="表示対象"
        >
          {[{ id: 'both', name: 'ふたり', tag: '合計' }, ...ordered.map((m) => ({ id: m.id, name: m.name, tag: m.id === viewerId ? '自分' : '相手' }))].map((o) => {
            const on = viewpoint === o.id
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => set({ viewpoint: o.id })}
                className={cn(
                  'flex min-h-12 min-w-0 flex-col items-center justify-center rounded-[9px] border-b-2 px-1 leading-tight transition',
                  on ? 'border-rail bg-surface shadow-sm' : 'border-transparent text-muted active:bg-line/50',
                )}
              >
                <span className="max-w-full truncate text-[15px] font-semibold">{o.name}</span>
                <span className="text-[11px] font-medium text-muted">{o.tag}</span>
              </button>
            )
          })}
        </div>

        {/* 選択中の条件 */}
        {chips.length > 0 && (
          <div className="-mt-1 flex flex-wrap items-center gap-2" aria-label="選択中の条件">
            {chips.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setFilter(c.remove(filter))}
                aria-label={`${c.label}を解除`}
                className="inline-flex min-h-9 max-w-full items-center gap-1 rounded-full border border-rail/30 bg-rail-soft py-1 pl-3 pr-2 text-[14px] font-semibold text-rail active:bg-rail/20"
              >
                <span className="min-w-0 truncate">{c.label}</span>
                <X className="h-3.5 w-3.5 shrink-0" aria-hidden />
              </button>
            ))}
            <button type="button" onClick={() => setFilter({})} className="min-h-9 whitespace-nowrap px-1 text-[14px] font-semibold text-muted underline">
              全て解除
            </button>
          </div>
        )}

        {!hasExpenses ? (
          <EmptyState title="まだ支出がありません" hint="支出を登録すると、ここに旅の内訳が集まります。" />
        ) : (
          <>
            {/* サマリー: 切符 */}
            <section aria-label="サマリー" className="relative overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_6px_16px_rgba(23,32,29,0.10)]">
              <span className="absolute inset-y-0 left-0 w-1.5 bg-ticket" aria-hidden />
              <div className="pb-3 pl-7 pr-5 pt-4">
                <p className="text-[14px] font-semibold text-muted">
                  {heroLabel}
                  {active && <span className="ml-1.5 rounded-md bg-rail-soft px-1.5 py-0.5 text-[12px] text-rail">絞り込み中</span>}
                </p>
                <p className={cn('mt-0.5 text-[46px] font-bold leading-none tracking-[-0.01em]', num)}>{formatJpy(shown)}</p>
                <p className={cn('mt-1.5 text-[13px] text-muted', num)}>
                  {sm.count}件{sm.count !== sm.allCount && `（未確定を除く。全${sm.allCount}件）`}
                </p>
              </div>
              <div className="ticket-perforation" aria-hidden>
                <span />
              </div>
              <div className="py-3 pl-7 pr-5">
                <dl className="grid grid-cols-3 gap-2 text-center">
                  {[
                    { k: '総額', v: sm.total, strong: viewpoint === 'both' },
                    ...ordered.map((m) => ({ k: m.name, v: sm.byMember[m.id] ?? 0, strong: viewpoint === m.id })),
                  ].map((x) => (
                    <div key={x.k} className="min-w-0">
                      <dt className="truncate text-[12px] text-muted">{x.k}</dt>
                      <dd className={cn('whitespace-nowrap text-[15px]', num, x.strong ? 'font-bold' : 'font-medium')}>{formatJpy(x.v)}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 flex items-baseline justify-between gap-3 border-t border-line pt-2.5">
                  <span className="text-[14px] font-semibold">1日平均</span>
                  <span className={cn('text-[17px] font-bold', num)}>{formatJpy(sm.perDay)}</span>
                </p>
                <p className="mt-0.5 text-[12px] text-muted">{basisText}</p>
              </div>
            </section>

            {/* 未確定は別枠 */}
            {unsettled.incomplete && (
              <section aria-label="未確定の支出" className="rounded-[14px] border border-dashed border-warn/50 bg-warn-soft/60 p-3.5 text-[13px]">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 font-semibold text-warn">
                    未確定 <span className={num}>{unsettled.provisional.count + unsettled.pending.count}</span>件は上の合計に入っていません
                  </p>
                  <Link href="/pending" className="-my-2 inline-flex min-h-11 shrink-0 items-center whitespace-nowrap font-bold text-rail underline">
                    確認する
                  </Link>
                </div>
                <ul className="mt-1 space-y-0.5 text-ink">
                  {unsettled.provisional.count > 0 && (
                    <li>
                      {STATUS_LABEL.provisional} <span className={num}>{unsettled.provisional.count}</span>件・暫定{' '}
                      <span className={cn('font-semibold', num)}>≒{formatJpy(unsettled.provisional.shown)}</span>
                    </li>
                  )}
                  {unsettled.pending.count > 0 && (
                    <li>
                      {STATUS_LABEL.pending} <span className={num}>{unsettled.pending.count}</span>件・
                      {(Object.entries(unsettled.pending.byCurrency) as [Currency, number][]).map(([c, v]) => formatMoney(v, c)).join('、')}
                    </li>
                  )}
                </ul>
              </section>
            )}

            {sm.allCount === 0 ? (
              <div className="rounded-[14px] border border-dashed border-line px-4 py-9 text-center">
                <p className="font-semibold">条件に合う支出がありません</p>
                <button type="button" onClick={() => setFilter({})} className="mt-2 min-h-11 px-3 font-bold text-rail underline">
                  絞り込みを全て解除
                </button>
              </div>
            ) : (
              <>
                {/* カテゴリ別 */}
                <Section title="カテゴリ別" aside={report.byCategory.length > 0 ? 'タップで絞り込み' : undefined}>
                  {report.byCategory.length === 0 ? (
                    <p className="py-4 text-center text-[13px] text-muted">確定した支出がありません</p>
                  ) : (
                    <>
                      <Donut
                        rows={report.byCategory}
                        centerLabel={heroLabel}
                        centerValue={sm.shown}
                        selected={(r) => catSelected(r.categoryId)}
                        onSelect={(r) => tog('categoryIds', r.categoryId ?? UNCLASSIFIED)}
                      />
                      <div className="mt-3 space-y-0.5">
                        {report.byCategory.map((r) => (
                          <BarRow
                            key={r.categoryId ?? 'none'}
                            lead={<Dot color={categoryColor(r)} />}
                            name={`${r.emoji ? `${r.emoji} ` : ''}${r.name}`}
                            amount={r.amount}
                            share={r.share}
                            count={r.count}
                            color={categoryColor(r)}
                            selected={catSelected(r.categoryId)}
                            onClick={() => tog('categoryIds', r.categoryId ?? UNCLASSIFIED)}
                          />
                        ))}
                      </div>
                    </>
                  )}
                </Section>

                {/* エリア別 */}
                <Section title="エリア別">
                  <div className="mb-2 grid grid-cols-2 gap-1 rounded-[10px] bg-subtle p-1" role="radiogroup" aria-label="エリアの粒度">
                    {(['country', 'city'] as AreaMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={view.areaMode === m}
                        onClick={() => set({ areaMode: m })}
                        className={cn(
                          'min-h-10 rounded-[8px] border-b-2 text-[14px] font-semibold',
                          view.areaMode === m ? 'border-rail bg-surface shadow-sm' : 'border-transparent text-muted',
                        )}
                      >
                        {m === 'country' ? '国別' : '都市別'}
                      </button>
                    ))}
                  </div>
                  {areaRows.length === 0 ? (
                    <p className="py-4 text-center text-[13px] text-muted">確定した支出がありません</p>
                  ) : (
                    <div className="space-y-0.5">
                      {areaRows.map((r) => {
                        const cities = r.cities ?? []
                        const open = expanded.has(r.key)
                        return (
                          <div key={r.key}>
                            <BarRow
                              lead={<span className="w-6 shrink-0 text-center text-[17px] leading-none">{r.flag ?? r.countryFlag ?? (r.kind === 'none' ? '' : '📍')}</span>}
                              name={r.name}
                              sub={view.areaMode === 'city' && r.countryName ? r.countryName : undefined}
                              amount={r.amount}
                              share={r.share}
                              count={r.count}
                              color={areaColor(r)}
                              selected={areaSelected(r.key, areaKeyList)}
                              onClick={() => tog(areaKeyList, r.key)}
                              trailing={
                                cities.length > 0 ? (
                                  <button
                                    type="button"
                                    aria-expanded={open}
                                    aria-label={`${r.name}の都市内訳`}
                                    onClick={() =>
                                      setExpanded((s) => {
                                        const n = new Set(s)
                                        if (n.has(r.key)) n.delete(r.key)
                                        else n.add(r.key)
                                        return n
                                      })
                                    }
                                    className="flex w-11 shrink-0 items-center justify-center rounded-[10px] text-muted active:bg-subtle"
                                  >
                                    <ChevronDown className={cn('h-5 w-5 transition-transform', open && 'rotate-180')} />
                                  </button>
                                ) : undefined
                              }
                            />
                            {open &&
                              cities.map((c) => (
                                <BarRow
                                  key={c.key}
                                  indent
                                  name={c.name}
                                  amount={c.amount}
                                  share={r.amount > 0 ? c.amount / r.amount : 0}
                                  count={c.count}
                                  color={areaColor(c)}
                                  selected={areaSelected(c.key, 'cityIds')}
                                  onClick={() => tog('cityIds', c.key)}
                                />
                              ))}
                          </div>
                        )
                      })}
                    </div>
                  )}
                  {view.areaMode === 'country' && areaRows.some((r) => (r.cities?.length ?? 0) > 0) && (
                    <p className="mt-2 px-1 text-[12px] text-muted">右の矢印で都市の内訳を開けます（内訳の棒は国の中での割合）。</p>
                  )}
                </Section>

                {/* 日別 */}
                <Section title="日別" aside={report.byDay.length > 5 ? '横にスクロール' : undefined}>
                  <DayBars
                    rows={report.byDay}
                    selectedDate={singleDay}
                    dateFrom={filter.dateFrom}
                    dateTo={filter.dateTo}
                    onSelect={(d) => setFilter(toggleDay(filter, d))}
                  />
                  {singleDay ? (
                    (() => {
                      const row = report.byDay.find((d) => d.date === singleDay)
                      return (
                        <button
                          type="button"
                          onClick={jumpToList}
                          className="mt-2 flex min-h-11 w-full items-center justify-between gap-2 rounded-[10px] bg-ticket/25 px-3 text-left active:bg-ticket/40"
                        >
                          <span className="min-w-0 truncate text-[14px] font-semibold">{formatDayLong(singleDay)}</span>
                          <span className={cn('shrink-0 whitespace-nowrap text-[14px]', num)}>
                            {formatJpy(row?.amount ?? 0)}・{listItems.filter((i) => i.expense.date === singleDay).length}件 <span className="font-sans font-bold text-rail">一覧へ ↓</span>
                          </span>
                        </button>
                      )
                    })()
                  ) : (
                    <p className="mt-1 px-1 text-[12px] text-muted">日付をタップすると、その日の支出に絞れます。</p>
                  )}
                </Section>

                {/* タグ別 */}
                {(report.byTag.length > 0 || state.tags.length > 0) && (
                  <Section title="タグ別">
                    {report.byTag.length === 0 ? (
                      <p className="py-3 text-center text-[13px] text-muted">タグが付いた確定済みの支出がありません</p>
                    ) : (
                      <div className="space-y-0.5">
                        {report.byTag.map((r) => (
                          <BarRow
                            key={r.tagId}
                            name={`${r.emoji ?? '#'}${r.emoji ? ' ' : ''}${r.name}`}
                            amount={r.amount}
                            share={r.share}
                            count={r.count}
                            color="var(--color-rail)"
                            selected={(filter.tagIds ?? []).includes(r.tagId)}
                            onClick={() => tog('tagIds', r.tagId)}
                          />
                        ))}
                        {report.untagged.count > 0 && (
                          <BarRow
                            name="タグなし"
                            amount={report.untagged.amount}
                            share={report.untagged.share}
                            count={report.untagged.count}
                            color={NEUTRAL_COLOR}
                            selected={(filter.tagIds ?? []).includes(UNCLASSIFIED)}
                            onClick={() => tog('tagIds', UNCLASSIFIED)}
                          />
                        )}
                      </div>
                    )}
                    <p className="mt-2 px-1 text-[12px] text-muted">タグの合計は重複するため総額になりません。</p>
                  </Section>
                )}
              </>
            )}

            {/* 分類状況 */}
            {allClassified ? (
              <p className="flex items-center justify-center gap-1.5 py-1 text-[13px] text-muted">
                <Check className="h-4 w-4 text-receive" aria-hidden />
                エリアもカテゴリも、すべて分類済みです
              </p>
            ) : (
              classification.total > 0 && (
                <Section title="分類の状況">
                  <ul className={cn('space-y-1.5 text-[14px]', num)}>
                    {[
                      { k: 'エリア', n: classification.areaClassified },
                      { k: 'カテゴリ', n: classification.categoryClassified },
                    ].map((x) => (
                      <li key={x.k} className="flex items-center gap-3">
                        <span className="w-16 shrink-0 font-sans font-semibold">{x.k}</span>
                        <span className="block h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-subtle" aria-hidden>
                          <span className="block h-full rounded-full bg-rail" style={{ width: `${(x.n / classification.total) * 100}%` }} />
                        </span>
                        <span className="shrink-0 whitespace-nowrap">
                          {x.n}/{classification.total}件（{Math.round((x.n / classification.total) * 100)}%）
                        </span>
                      </li>
                    ))}
                  </ul>
                  <Link href="/classify" className="-mb-2 mt-2 flex min-h-12 items-center justify-between rounded-[10px] text-[15px] font-bold text-rail active:bg-rail-soft">
                    未分類の支出を整理する
                    <ChevronRight className="h-5 w-5" aria-hidden />
                  </Link>
                </Section>
              )
            )}

            {/* 対象の支出 */}
            <section id="report-list" aria-label="対象の支出" className="scroll-mt-16">
              <h2 className="mb-2 flex items-baseline gap-2 px-1 text-[15px] font-bold">
                {active ? '条件に合う支出' : 'すべての支出'}
                <span className={cn('text-[13px] font-medium text-muted', num)}>{listItems.length}件</span>
              </h2>
              {listItems.length === 0 ? (
                <p className="rounded-[14px] border border-dashed border-line px-4 py-8 text-center text-[13px] text-muted">表示する支出がありません</p>
              ) : (
                <div className="space-y-4">
                  {groups.map((g) => (
                    <div key={g.date}>
                      <h3 className={cn('mb-1.5 px-1 text-[13px] font-semibold text-muted', num)}>{formatDayLong(g.date)}</h3>
                      <ul className="divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface">
                        {g.items.map(({ expense: e, status, jpy, amount }) => {
                          const cat = e.categoryId ? state.categories.find((c) => c.id === e.categoryId) : undefined
                          const area = areaNameOf(e.areaId)
                          return (
                            <li key={e.id}>
                              <Link
                                href={`/expense/${e.id}`}
                                onClick={() => setReturnTo('/report')}
                                className="flex min-h-14 items-center gap-3 px-3 py-2.5 active:bg-paper"
                              >
                                <span className="h-9 w-1.5 shrink-0 rounded-full" style={{ background: cat?.color ?? NEUTRAL_COLOR }} aria-hidden />
                                <div className="min-w-0 flex-1">
                                  <p className={cn('truncate text-[15px] font-semibold', !e.title && 'text-muted')}>{e.title || '名称なし'}</p>
                                  <p className="truncate text-[13px] text-muted">
                                    {[cat ? `${cat.emoji ?? ''}${cat.name}` : '未分類', area, nameOfMember(e.payerId), methodLabel(e, state.wallets)]
                                      .filter(Boolean)
                                      .join('・')}
                                  </p>
                                </div>
                                <div className="shrink-0 text-right">
                                  <p className="whitespace-nowrap font-num text-base font-semibold tabular-nums">{formatMoney(e.amount, e.currency)}</p>
                                  <p className="flex items-center justify-end gap-1.5 whitespace-nowrap font-num text-[13px] tabular-nums text-muted">
                                    {jpy === null
                                      ? '—'
                                      : viewpoint === 'both'
                                        ? e.currency !== 'JPY'
                                          ? `${status === 'confirmed' ? '' : '≒'}${formatJpy(jpy)}`
                                          : ''
                                        : `負担 ${status === 'confirmed' || status === 'cash' ? '' : '≒'}${formatJpy(amount)}`}
                                    <StatusBadge status={status} />
                                  </p>
                                </div>
                              </Link>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  ))}
                  {listItems.length > shownCount && (
                    <button
                      type="button"
                      onClick={() => setShownCount((n) => n + LIST_PAGE)}
                      className="h-12 w-full rounded-[12px] border border-line bg-surface font-semibold text-rail active:bg-subtle"
                    >
                      さらに{Math.min(LIST_PAGE, listItems.length - shownCount)}件を表示
                    </button>
                  )}
                </div>
              )}
            </section>
          </>
        )}
        {loading && (
          <p className="text-center text-[12px] text-muted" role="status">
            最新の情報を確認しています…
          </p>
        )}
      </main>

      <FilterSheet
        open={filterOpen}
        onOpenChange={setFilterOpen}
        filter={filter}
        onChange={setFilter}
        areas={state.areas}
        categories={state.categories}
        tags={state.tags}
        members={members}
        matchCount={report.items.length}
      />
    </>
  )
}
