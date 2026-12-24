import { ChevronLeft } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'wouter'
import { KOT_EFFECTS, KOT_TIERS, KOT_TIER_EN, KOT_TIER_LABEL, SPRITE_FRAMES, kotById, type KotEffect, type KotFound } from '@shared/kot'
import { ErrorBox, PageHeader, Spinner } from '@/components/common'
import { KotSprite, preloadSprite } from '@/components/KotSprite'
import { KotStage } from '@/components/KotStage'
import { KotTicket } from '@/components/KotTicket'
import { Button } from '@/components/ui/button'
import { createBag, type Bag } from '@/lib/kotBag'
import { useKotCollection } from '@/lib/kotCollection'
import { firstAreaLabel, formatFirstSeen, newEffectIds, unlockPercent } from '@/lib/kotInfo'
import { discoveredCount, KOT_TOTAL } from '@/lib/kotTicket'
import { useStore } from '@/lib/store'
import { prefersReducedMotion } from '@/lib/motion'
import { cn } from '@/lib/utils'

const GUIDE_LINE = 'どのコットに会えたかな？'
/** 図鑑を開いてこの時間見ていたら、NEW を確認済みにする */
const SEEN_DWELL_MS = 3000

interface Shown {
  id: string
  run: number
  /** スプライトが読めたか。読めなければ猫は出さず、名前だけ見せる */
  ok: boolean
}

/** 図鑑のページ。発見状態は二人で共有で、ここでは何も書き込まない。 */
export function KotPage() {
  const { data, error, loading, reload, markSeen } = useKotCollection()
  const { state } = useStore()
  const timeZone = state?.trip.timezone ?? null
  const [shown, setShown] = useState<Shown | null>(null)
  const [play, setPlay] = useState(false)
  const bag = useRef<Bag | null>(null)
  const runRef = useRef(0)
  const reduced = prefersReducedMotion()

  const counts = useMemo(() => new Map((data?.found ?? []).map((f) => [f.effectId, f.count])), [data])
  const foundBy = useMemo(() => new Map((data?.found ?? []).map((f) => [f.effectId, f])), [data])

  // NEW は、開いている間は残す（確認済みにしても、この画面を閉じるまで印は消さない）。タップしたセルは先に消す
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(new Set())
  const posted = useRef(new Set<string>())
  useEffect(() => {
    const ids = newEffectIds(data?.found ?? [])
    // 取得結果（外部）から NEW の対象を取り込む
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (ids.length > 0) setNewIds((cur) => (ids.every((i) => cur.has(i)) ? cur : new Set([...cur, ...ids])))
  }, [data])
  useEffect(() => {
    if (newIds.size === 0) return
    const t = setTimeout(() => {
      const ids = [...newIds].filter((i) => !posted.current.has(i))
      if (ids.length === 0) return
      ids.forEach((i) => posted.current.add(i))
      void markSeen(ids)
    }, SEEN_DWELL_MS)
    return () => clearTimeout(t)
  }, [newIds, markSeen])
  const pick = useCallback(
    (id: string) => {
      setNewIds((cur) => {
        if (!cur.has(id)) return cur
        const n = new Set(cur)
        n.delete(id)
        return n
      })
      if (!posted.current.has(id)) {
        posted.current.add(id)
        void markSeen([id])
      }
    },
    [markSeen],
  )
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

  const onPick = useCallback(
    (id: string) => {
      pick(id)
      void show(id)
    },
    [pick, show],
  )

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
                  <span className="ml-2 text-[15px] font-semibold text-muted">{unlockPercent(found, KOT_TOTAL)}%</span>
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
                {!play && shownFound && foundBy.get(shown?.id ?? '') && <Detail found={foundBy.get(shown?.id ?? '')!} timeZone={timeZone} />}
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
                        <Cell effect={e} count={counts.get(e.id)} isNew={newIds.has(e.id)} selected={shown?.id === e.id} onPick={() => onPick(e.id)} />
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

/** 選んだコットの、初めて会った日時・都市・回数。無い情報は出さない */
function Detail({ found, timeZone }: { found: KotFound; timeZone: string | null }) {
  const at = formatFirstSeen(found.firstAt, timeZone)
  const area = firstAreaLabel(found)
  return (
    <dl data-testid="kot-detail" className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-[14px] border border-line bg-surface px-3.5 py-2.5 text-[14px]">
      {at && (
        <>
          <dt className="text-muted">初めて会った</dt>
          <dd className="font-num font-semibold tabular-nums">{at}</dd>
        </>
      )}
      {area && (
        <>
          <dt className="text-muted">場所</dt>
          <dd className="min-w-0 break-words font-semibold">{area}</dd>
        </>
      )}
      <dt className="text-muted">会った回数</dt>
      <dd className="font-semibold">
        <span className="font-num tabular-nums">{found.count}</span>回
      </dd>
    </dl>
  )
}

function Cell({ effect, count, isNew, selected, onPick }: { effect: KotEffect; count: number | undefined; isNew: boolean; selected: boolean; onPick: () => void }) {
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
    <button type="button" onClick={onPick} className={cn(base, 'relative', selected ? 'border-rail ring-2 ring-rail/25' : 'border-line')} aria-label={`${effect.name}（${count}回）を見る${isNew ? '（新しく会えたコット）' : ''}`}>
      {isNew && (
        <span data-testid="kot-new" className="kot-new" aria-hidden>
          NEW
        </span>
      )}
      <KotSprite sprite={effect.sprite} frame={last} size={72} />
      <span className="line-clamp-2 w-full break-words text-[13px] font-semibold leading-tight [word-break:keep-all]">{effect.name}</span>
      <span className="mt-auto text-[13px] leading-none text-muted">
        <span className="font-num tabular-nums">{count}</span>回
      </span>
    </button>
  )
}
