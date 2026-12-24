import { ChevronRight } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'wouter'
import { kotById, SPRITE_FRAMES } from '@shared/kot'
import { formatJpy, formatMoney } from '@shared/money'
import type { AreaRow, CategoryRow } from '@shared/report'
import { cn, formatDay } from '@/lib/utils'
import type { CreatorCounts, FavoriteKot, FinaleData, FinaleSettlement, TopExpense } from '@/lib/finale'
import { KotSprite } from '../KotSprite'
import { ErrorBox } from '../common'

const NEUTRAL = '#9aa39e'
const card = 'rounded-[14px] border border-line bg-surface'

export function Rise({ delay = 0, className, children, label }: { delay?: number; className?: string; children: ReactNode; label?: string }) {
  return (
    <section aria-label={label} className={cn('finale-rise', className)} style={{ ['--finale-delay' as string]: `${delay}ms` } as CSSProperties}>
      {children}
    </section>
  )
}

function Heading({ children }: { children: ReactNode }) {
  return (
    <div className="mb-2 px-1">
      <h2 className="text-[15px] font-bold">{children}</h2>
    </div>
  )
}

function Note({ children }: { children: ReactNode }) {
  return <p className={cn(card, 'px-4 py-3 text-[14px] text-muted')}>{children}</p>
}

/** 総支出の大きな切符。下の半券に件数・都市・コット */
export function TotalTicket({ data, kot }: { data: FinaleData; kot: { found: number; total: number } | null }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_6px_16px_rgba(23,32,29,0.10)]">
      <span className="absolute inset-y-0 left-0 w-1.5 bg-ticket" aria-hidden />
      <div className="pb-3 pl-7 pr-5 pt-5">
        <p className="text-[15px] font-semibold text-muted">ふたりの旅の総支出</p>
        <p className="mt-1 whitespace-nowrap font-num text-[48px] font-bold leading-none tracking-[-0.01em] tabular-nums" data-testid="finale-total">
          {formatJpy(data.total)}
        </p>
      </div>
      <div className="ticket-perforation" aria-hidden>
        <span />
      </div>
      <dl className="grid grid-cols-3 gap-1 py-3 pl-7 pr-4 text-center">
        <Stat label="登録" value={String(data.count)} unit="件" />
        <Stat label="訪れた都市" value={String(data.cityCount)} unit="都市" />
        <Stat label="出会ったコット" value={kot ? String(kot.found) : '–'} unit={kot ? `/${kot.total}` : ''} />
      </dl>
    </div>
  )
}

function Stat({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] font-semibold leading-tight text-muted [word-break:keep-all]">{label}</dt>
      <dd className="mt-0.5 whitespace-nowrap font-num tabular-nums">
        <span className="text-[26px] font-bold leading-none">{value}</span>
        <span className="ml-0.5 text-[13px] font-semibold text-muted">{unit}</span>
      </dd>
    </div>
  )
}

function Bar({ share, color }: { share: number; color: string }) {
  return (
    <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-subtle" aria-hidden>
      <span className="block h-full rounded-full" style={{ width: `${Math.max(share > 0 ? 3 : 0, Math.round(share * 100))}%`, background: color }} />
    </span>
  )
}

export function CategorySection({ rows, onlyNone }: { rows: CategoryRow[]; onlyNone: boolean }) {
  return (
    <>
      <Heading>用途別</Heading>
      {rows.length === 0 ? (
        <Note>確定した支出がまだありません。</Note>
      ) : (
        <ul className={cn(card, 'divide-y divide-line px-4')}>
          {rows.map((r) => (
            <li key={r.categoryId ?? 'none'} className="py-3">
              <div className="flex items-baseline gap-2">
                <span aria-hidden className="w-5 shrink-0 text-center">
                  {r.emoji ?? <span className="inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: r.color ?? NEUTRAL }} />}
                </span>
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{r.name}</span>
                <span className="shrink-0 whitespace-nowrap font-num text-[16px] font-semibold tabular-nums">{formatJpy(r.amount)}</span>
              </div>
              <div className="pl-7">
                <Bar share={r.share} color={r.color ?? NEUTRAL} />
                <p className="mt-0.5 font-num text-[12px] tabular-nums text-muted">
                  {r.count}件・{Math.round(r.share * 100)}%
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {onlyNone && rows.length > 0 && <ClassifyHint>用途がまだ設定されていません。</ClassifyHint>}
    </>
  )
}

function areaColor(r: Pick<AreaRow, 'kind'>): string {
  return r.kind === 'none' ? NEUTRAL : r.kind === 'common' ? 'var(--color-ticket)' : 'var(--color-rail)'
}

export function CitySection({ rows, route, onlyNone }: { rows: AreaRow[]; route: FinaleData['route']; onlyNone: boolean }) {
  return (
    <>
      <Heading>都市別</Heading>
      {route.length > 0 && <RouteLine route={route} />}
      {rows.length === 0 ? (
        <Note>確定した支出がまだありません。</Note>
      ) : (
        <ul className={cn(card, 'divide-y divide-line px-4')}>
          {rows.map((r) => (
            <li key={r.key} className="py-3">
              <div className="flex items-baseline gap-2">
                <span aria-hidden className="w-5 shrink-0 text-center">
                  {r.flag ?? r.countryFlag ?? ''}
                </span>
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{r.name}</span>
                <span className="shrink-0 whitespace-nowrap font-num text-[16px] font-semibold tabular-nums">{formatJpy(r.amount)}</span>
              </div>
              <div className="pl-7">
                <Bar share={r.share} color={areaColor(r)} />
                <p className="mt-0.5 font-num text-[12px] tabular-nums text-muted">
                  {r.count}件・{Math.round(r.share * 100)}%
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {onlyNone && rows.length > 0 && <ClassifyHint>都市がまだ設定されていません。</ClassifyHint>}
    </>
  )
}

/** 路線図: 訪れた順に駅を並べ、最後は終点（おかえり） */
function RouteLine({ route }: { route: FinaleData['route'] }) {
  return (
    <ol className={cn(card, 'finale-route mb-3 space-y-3 px-4 py-4')} aria-label="訪れた順">
      {route.map((s, i) => (
        <li key={`${s.name}-${i}`} className="flex items-center gap-3">
          <span className="finale-station" aria-hidden />
          <span className="min-w-0 truncate text-[15px] font-semibold">
            {s.flag ? <span aria-hidden>{s.flag} </span> : null}
            {s.name}
          </span>
        </li>
      ))}
      <li className="flex items-center gap-3">
        <span className="finale-station finale-station-end" aria-hidden />
        <span className="text-[15px] font-bold text-rail">終点 おかえり</span>
      </li>
    </ol>
  )
}

function ClassifyHint({ children }: { children: ReactNode }) {
  return (
    <p className="mt-2 flex items-center justify-between gap-3 px-1 text-[13px] text-muted">
      <span>{children}</span>
      <Link href="/classify" className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap font-bold text-rail underline">
        分類する
      </Link>
    </p>
  )
}

export function TopSection({ top }: { top: TopExpense | null }) {
  return (
    <>
      <Heading>いちばん高かった支出</Heading>
      {top === null ? (
        <Note>円に換算できた支出がまだありません。</Note>
      ) : (
        <div className={cn(card, 'px-4 py-3.5')}>
          <p className="break-words text-[16px] font-bold">{top.title || '名称なし'}</p>
          <p className="mt-1 whitespace-nowrap font-num text-[30px] font-bold leading-none tabular-nums">
            {top.approx ? '≒' : ''}
            {formatJpy(top.jpy)}
          </p>
          {top.currency !== 'JPY' && <p className="mt-1 font-num text-[13px] tabular-nums text-muted">{formatMoney(top.amount, top.currency)}</p>}
          <p className="mt-1.5 text-[13px] text-muted">
            {formatDay(top.date)}
            {top.areaName ? `・${top.areaFlag ? `${top.areaFlag} ` : ''}${top.areaName}` : '・都市は未設定'}
          </p>
        </div>
      )}
    </>
  )
}

export function KotSection({
  favorite,
  progress,
  loading,
  error,
  onRetry,
}: {
  favorite: FavoriteKot | null
  progress: { found: number; total: number }
  loading: boolean
  error: string | null
  onRetry: () => void
}) {
  const effect = favorite ? kotById(favorite.effectId) : undefined
  return (
    <>
      <Heading>コットとの思い出</Heading>
      {error && !favorite ? (
        <ErrorBox message={error} onRetry={onRetry} />
      ) : loading ? (
        <Note>読み込み中…</Note>
      ) : (
        <Link href="/kot" className={cn(card, 'flex min-h-20 items-center gap-3 px-4 py-3 active:bg-paper')}>
          {effect ? <KotSprite sprite={effect.sprite} frame={SPRITE_FRAMES[effect.sprite] - 1} size={64} className="shrink-0" /> : null}
          <div className="min-w-0 flex-1">
            {favorite ? (
              <>
                <p className="text-[13px] font-semibold text-muted [word-break:keep-all]">いちばん会ったコット</p>
                <p className="truncate text-[17px] font-bold">{favorite.name}</p>
                <p className="font-num text-[13px] tabular-nums text-muted">{favorite.count}回</p>
              </>
            ) : (
              <p className="text-[15px] font-semibold">まだコットに会えていません</p>
            )}
            <p className="mt-0.5 text-[13px] text-muted">
              解放した種類 <span className="font-num font-semibold tabular-nums text-ink">{progress.found}</span>
              <span className="font-num tabular-nums"> / {progress.total}</span>
            </p>
          </div>
          <ChevronRight className="h-5 w-5 shrink-0 text-muted" aria-hidden />
        </Link>
      )}
    </>
  )
}

export function CreatorSection({ creators }: { creators: CreatorCounts }) {
  return (
    <>
      <Heading>登録した回数</Heading>
      <div className={cn(card, 'px-4 py-3')}>
        {creators.allUnknown ? (
          <p className="text-[14px] text-muted">登録者の記録は途中から始まりました。この旅の分には、誰が登録したかの記録がありません。</p>
        ) : (
          <>
            <ul className="grid grid-cols-2 gap-3">
              {creators.members.map((m) => (
                <li key={m.memberId} className="min-w-0 rounded-xl bg-paper px-3 py-2.5 text-center">
                  <p className="truncate text-[13px] font-semibold text-muted">{m.name}</p>
                  <p className="font-num tabular-nums">
                    <span className="text-[28px] font-bold leading-none">{m.count}</span>
                    <span className="ml-0.5 text-[13px] font-semibold text-muted">件</span>
                  </p>
                </li>
              ))}
            </ul>
            {creators.unknown > 0 && (
              <p className="mt-2.5 text-[13px] text-muted">
                記録なし <span className="font-num tabular-nums">{creators.unknown}</span>件（登録者の記録は途中から始まりました）
              </p>
            )}
          </>
        )}
      </div>
    </>
  )
}

export function SettlementSection({ s }: { s: FinaleSettlement }) {
  return (
    <>
      <Heading>最後の精算</Heading>
      <div className="relative overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_6px_16px_rgba(23,32,29,0.10)]">
        <span className="absolute inset-y-0 left-0 w-1.5 bg-ticket" aria-hidden />
        <div className="py-4 pl-7 pr-5">
          {s.transfer ? (
            <>
              <p className="text-[15px] font-semibold [word-break:keep-all]">
                <span className="font-bold">{s.transfer.fromName}</span> から <span className="font-bold">{s.transfer.toName}</span> へ
              </p>
              <p className="mt-1 whitespace-nowrap font-num text-[44px] font-bold leading-none tabular-nums" data-testid="finale-settle">
                {formatJpy(s.transfer.amount)}
              </p>
            </>
          ) : (
            <>
              <p className="text-[15px] font-semibold text-muted">精算なし</p>
              <p className="mt-1 font-num text-[44px] font-bold leading-none text-muted" data-testid="finale-settle">
                ¥0
              </p>
            </>
          )}
          <p className="mt-1.5 text-[13px] text-muted">確定している支出での金額です。</p>
        </div>
        {s.incomplete && (
          <>
            <div className="ticket-perforation" aria-hidden>
              <span />
            </div>
            <div className="space-y-1 bg-warn-soft/60 py-3 pl-7 pr-5 text-[13px]">
              <p className="font-bold text-warn">
                未確定が{s.provisionalCount + s.pendingCount}件あります
                <span className="font-semibold">
                  （{[s.provisionalCount > 0 ? `請求待ち${s.provisionalCount}` : null, s.pendingCount > 0 ? `換算待ち${s.pendingCount}` : null].filter(Boolean).join('・')}）
                </span>
              </p>
              {s.provisional && (
                <p>
                  カード暫定分を含めると {s.provisional.fromName} から {s.provisional.toName} へ{' '}
                  <span className="whitespace-nowrap font-num font-semibold tabular-nums">{formatJpy(s.provisional.amount)}</span>
                </p>
              )}
              {s.pendingCount > 0 && <p className="text-muted">換算待ちの分は金額に入っていません。</p>}
              <p className="text-muted">確定すると金額が変わることがあります。</p>
              <Link href="/pending" className="inline-flex min-h-11 items-center whitespace-nowrap font-bold text-rail underline">
                未確定を確認する
              </Link>
            </div>
          </>
        )}
      </div>
    </>
  )
}
