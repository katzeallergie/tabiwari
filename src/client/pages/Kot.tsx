import { ChevronLeft } from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Link } from 'wouter'
import { KOT_EFFECTS, KOT_TIERS, KOT_TIER_EN, KOT_TIER_LABEL, SPRITE_FRAMES, kotById, type KotEffect } from '@shared/kot'
import { ErrorBox, PageHeader, Spinner } from '@/components/common'
import { KotSprite, preloadSprite } from '@/components/KotSprite'
import { KotStage } from '@/components/KotStage'
import { KotTicket } from '@/components/KotTicket'
import { Button } from '@/components/ui/button'
import { createBag, type Bag } from '@/lib/kotBag'
import { useKotCollection } from '@/lib/kotCollection'
import { discoveredCount, KOT_TOTAL } from '@/lib/kotTicket'
import { prefersReducedMotion } from '@/lib/motion'
import { cn } from '@/lib/utils'

const GUIDE_LINE = 'どのコットに会えたかな？'

interface Shown {
  id: string
  run: number
  /** スプライトが読めたか。読めなければ猫は出さず、名前だけ見せる */
  ok: boolean
}

/** 図鑑のページ。発見状態は二人で共有で、ここでは何も書き込まない。 */
export function KotPage() {
  const { data, error, loading, reload } = useKotCollection()
  const [shown, setShown] = useState<Shown | null>(null)
  const [play, setPlay] = useState(false)
  const bag = useRef<Bag | null>(null)
  const runRef = useRef(0)
  const reduced = prefersReducedMotion()

  const counts = useMemo(() => new Map((data?.found ?? []).map((f) => [f.effectId, f.count])), [data])
  const found = discoveredCount(data?.found ?? [])

  const show = useCallback(async (id: string) => {
    const effect = kotById(id)
    if (!effect) return
    const run = ++runRef.current
    const ok = await preloadSprite(effect.sprite, 2500)
    if (run !== runRef.current) return
    // ステージはページの上にあるので、下のほうで押したときは先に戻る
    if (window.scrollY > 90) {
      window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
      await new Promise((r) => setTimeout(r, prefersReducedMotion() ? 0 : 320))
      if (run !== runRef.current) return
    }
    setShown({ id, run, ok })
  }, [])

  const next = useCallback(() => {
    bag.current ??= createBag(KOT_EFFECTS.map((e) => e.id))
    void show(bag.current.next())
  }, [show])

  const togglePlay = () => {
    if (play) {
      bag.current = null
      setPlay(false)
    } else {
      setPlay(true)
      next()
    }
  }

  const shownEffect = shown ? kotById(shown.id) : undefined
  const shownFound = shownEffect ? counts.has(shownEffect.id) : false

  return (
    <>
      <PageHeader
        title="コット図鑑"
        back={
          <Link href="/settings" className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink active:bg-subtle" aria-label="設定に戻る">
            <ChevronLeft className="h-6 w-6" />
          </Link>
        }
      />
      <main className="mx-auto max-w-md space-y-5 px-4 pb-16 pt-1">
        <div className="flex items-center gap-3">
          <span aria-hidden className="kot-guide shrink-0" />
          <p className="kot-bubble min-w-0 flex-1 rounded-[14px] border border-line bg-surface px-3 py-2 text-[15px] font-semibold">{GUIDE_LINE}</p>
        </div>

        {error && !data && <ErrorBox message={error} onRetry={reload} />}
        {loading && !data && !error && <Spinner />}

        {data && (
          <>
            {error && <ErrorBox message={error} onRetry={reload} />}

            <section aria-label="発見数" className="flex items-end justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3">
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-muted">発見</p>
                <p className="font-num leading-none tabular-nums">
                  <span className="text-[44px] font-bold">{found}</span>
                  <span className="ml-1.5 text-[22px] font-semibold text-muted">/ {KOT_TOTAL}</span>
                </p>
              </div>
              <Button variant={play ? 'secondary' : 'outline'} onClick={togglePlay} aria-pressed={play} className="shrink-0">
                {play ? '遊ぶのをやめる' : 'コットと遊ぶ'}
              </Button>
            </section>

            <section aria-label="ステージ" className="kot-host -mx-4 pt-[108px]">
              <div className="mx-auto max-w-md px-4">
                <KotTicket stage={shown && shown.ok ? <KotStage key={shown.run} effectId={shown.id} reduced={reduced} /> : undefined}>
                  {shownEffect ? (
                    <>
                      <p className="truncate text-[17px] font-bold leading-snug" aria-live="polite">
                        {shownFound ? shownEffect.name : '？？？'}
                      </p>
                      <p className="mt-0.5 truncate text-[13px] text-muted">
                        {shownFound ? <span className={`kot-tier kot-tier-${shownEffect.tier} kot-tier-text`}>{KOT_TIER_LABEL[shownEffect.tier]}</span> : 'まだ会っていないコット'}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="truncate text-[17px] font-bold leading-snug">コットを選んでね</p>
                      <p className="mt-0.5 truncate text-[13px] text-muted">会えたコットをタップすると見られます</p>
                    </>
                  )}
                </KotTicket>
                {play && (
                  <div className="mt-3 space-y-2">
                    <Button size="lg" className="w-full" onClick={next}>
                      つぎのコット
                    </Button>
                    <p className="text-center text-[13px] text-muted">ここで見たものは、図鑑には記録されません。</p>
                  </div>
                )}
              </div>
            </section>

            {KOT_TIERS.map((tier) => {
              const list = KOT_EFFECTS.filter((e) => e.tier === tier)
              const got = list.filter((e) => counts.has(e.id)).length
              return (
                <section key={tier} aria-label={KOT_TIER_LABEL[tier]} className={`kot-tier kot-tier-${tier}`}>
                  <h2 className="flex items-center gap-2 px-1">
                    <span className="kot-tier-chip">{KOT_TIER_EN[tier]}</span>
                    <span className="min-w-0 flex-1 truncate text-[15px] font-bold">{KOT_TIER_LABEL[tier]}</span>
                    <span className="font-num text-[13px] font-semibold tabular-nums text-muted">
                      {got} / {list.length}
                    </span>
                  </h2>
                  <ul className="mt-2 grid grid-cols-3 gap-2">
                    {list.map((e) => (
                      <li key={e.id} className="min-w-0">
                        <Cell effect={e} count={counts.get(e.id)} selected={shown?.id === e.id} onPick={() => void show(e.id)} />
                      </li>
                    ))}
                  </ul>
                </section>
              )
            })}
          </>
        )}
      </main>
    </>
  )
}

function Cell({ effect, count, selected, onPick }: { effect: KotEffect; count: number | undefined; selected: boolean; onPick: () => void }) {
  const base = 'kot-cell kot-cell-tier flex min-h-[132px] w-full flex-col items-center justify-start gap-1 rounded-[14px] border bg-surface px-1.5 pb-2 pt-2.5 text-center'
  const last = SPRITE_FRAMES[effect.sprite] - 1
  if (count === undefined) {
    return (
      <div className={cn(base, 'border-line')} role="img" aria-label="まだ会っていないコット">
        <KotSprite sprite={effect.sprite} frame={last} size={72} className="kot-silhouette" />
        <span className="mt-auto text-[13px] font-semibold text-muted">？？？</span>
      </div>
    )
  }
  return (
    <button type="button" onClick={onPick} className={cn(base, selected ? 'border-rail ring-2 ring-rail/25' : 'border-line')} aria-label={`${effect.name}（${count}回）を見る`}>
      <KotSprite sprite={effect.sprite} frame={last} size={72} />
      <span className="line-clamp-2 w-full break-words text-[13px] font-semibold leading-tight [word-break:keep-all]">{effect.name}</span>
      <span className="mt-auto text-[13px] leading-none text-muted">
        <span className="font-num tabular-nums">{count}</span>回
      </span>
    </button>
  )
}
