import { ChevronLeft } from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'wouter'
import { EmptyState, PageHeader } from '@/components/common'
import { FinaleHero } from '@/components/finale/FinaleHero'
import {
  CategorySection,
  CitySection,
  CreatorSection,
  KotSection,
  Rise,
  SettlementSection,
  TopSection,
  TotalTicket,
} from '@/components/finale/FinaleSections'
import { buildFinale, finaleEntry, kotProgress, monthDay, periodLabel, pickFavoriteKot } from '@/lib/finale'
import { useKotCollection } from '@/lib/kotCollection'
import { prefersReducedMotion } from '@/lib/motion'
import { prefs } from '@/lib/prefs'
import { useLoaded } from '@/lib/store'
import '../finale.css'

/**
 * 旅行のフィナーレ（振り返り）。参照するだけで、精算・旅行の状態は何も変えない。
 * URL を直接開けば帰国日前でも見られる（その場合は「旅の途中のプレビュー」と出す）。
 */
export function FinalePage() {
  const { state } = useLoaded()
  const kot = useKotCollection()
  const data = useMemo(() => buildFinale(state), [state])
  const entry = finaleEntry(state.trip)
  const favorite = pickFavoriteKot(kot.data)
  const progress = kotProgress(kot.data)
  const period = periodLabel(state.trip.startDate, state.trip.endDate)
  const reduced = prefersReducedMotion()
  const animate = prefs.getKotPlay()

  return (
    <>
      <PageHeader
        title="旅のおわり"
        back={
          <Link href="/" className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink active:bg-subtle" aria-label="ホームに戻る">
            <ChevronLeft className="h-6 w-6" />
          </Link>
        }
      />
      <main className="mx-auto max-w-md space-y-6 px-4 pb-16 pt-1">
        {entry.kind !== 'open' && (
          <p role="note" className="-mb-2 text-center text-[12px] text-muted">
            旅の途中のプレビューです
          </p>
        )}

        <FinaleHero animate={animate} reduced={reduced} />

        <Rise label="旅のまとめ" delay={80} className="space-y-1.5">
          <p className="px-1 text-[13px] font-semibold text-muted">
            {state.trip.name}
            {period ? ` ・ ${period}` : ''}
          </p>
          {data.count === 0 ? (
            <EmptyState title="まだ記録がありません" hint="支出を登録すると、旅のまとめがここに並びます。" />
          ) : (
            <TotalTicket data={data} kot={kot.data ? progress : null} />
          )}
        </Rise>

        {data.count > 0 && (
          <>
            <Rise delay={120}>
              <CategorySection rows={data.categories} onlyNone={data.onlyUnclassifiedCategories} />
            </Rise>
            <Rise delay={160}>
              <CitySection rows={data.cities} route={data.route} onlyNone={data.onlyUnclassifiedCities} />
            </Rise>
            <Rise delay={200}>
              <TopSection top={data.top} />
            </Rise>
            <Rise delay={240}>
              <KotSection favorite={favorite} progress={progress} loading={kot.loading} error={kot.error} onRetry={kot.reload} />
            </Rise>
            <Rise delay={280}>
              <CreatorSection creators={data.creators} />
            </Rise>
            <Rise delay={320}>
              <SettlementSection s={data.settlement} />
            </Rise>
          </>
        )}

        <Rise delay={360} className="flex flex-col items-center gap-3 pb-2 pt-2 text-center" label="おしまい">
          <span className="finale-stamp" aria-hidden>
            <span className="text-[11px] font-bold tracking-widest">旅のおわり</span>
            <span className="font-num text-[20px] font-bold leading-tight tabular-nums">
              {state.trip.endDate ? monthDay(state.trip.endDate) : ''}
            </span>
          </span>
          <p className="text-[15px] font-semibold">ふたりの旅、おつかれさま。</p>
          <div className="flex flex-wrap justify-center gap-x-4">
            <Link href="/report" className="inline-flex min-h-11 items-center whitespace-nowrap text-[14px] font-bold text-rail underline">
              レポートで内訳を見る
            </Link>
            <Link href="/" className="inline-flex min-h-11 items-center whitespace-nowrap text-[14px] font-bold text-rail underline">
              ホームへ
            </Link>
          </div>
        </Rise>
      </main>
    </>
  )
}
