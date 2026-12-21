import type { ReactNode } from 'react'
import { UNCLASSIFIED, type ReportFilter } from '@shared/report'
import type { Area, Category, Member, PayMethod, Tag } from '@shared/types'
import { Sheet } from '@/components/ui/dialog'
import { toggleValue, type ListKey } from '@/lib/reportView'
import { cn } from '@/lib/utils'

function Opt({ on, onClick, children, dot }: { on: boolean; onClick: () => void; children: ReactNode; dot?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border px-3.5 text-[15px] font-semibold transition-colors',
        on ? 'border-rail bg-rail text-white' : 'border-line bg-surface text-ink active:bg-subtle',
      )}
    >
      {dot && <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/70" style={{ background: dot }} aria-hidden />}
      <span className="min-w-0 truncate">{children}</span>
    </button>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="py-3">
      <h3 className="mb-2 text-[13px] font-bold tracking-wider text-muted">{title}</h3>
      <div className="flex flex-wrap gap-2">{children}</div>
    </section>
  )
}

const METHODS: { v: PayMethod; label: string }[] = [
  { v: 'card', label: 'カード' },
  { v: 'cash', label: '現金' },
  { v: 'wallet', label: 'ウォレット' },
]

/** 絞り込み条件を選ぶボトムシート。同じ種類の中は OR、種類どうしは AND */
export function FilterSheet({
  open,
  onOpenChange,
  filter,
  onChange,
  areas,
  categories,
  tags,
  members,
  matchCount,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  filter: ReportFilter
  onChange: (f: ReportFilter) => void
  areas: Area[]
  categories: Category[]
  tags: Tag[]
  members: Member[]
  matchCount: number
}) {
  const has = (k: ListKey, v: string) => ((filter[k] ?? []) as string[]).includes(v)
  const tog = (k: ListKey, v: string) => onChange(toggleValue(filter, k, v))
  const sorted = <T extends { sortOrder: number; archivedAt: string | null }>(xs: T[]) =>
    [...xs].sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt) || a.sortOrder - b.sortOrder)
  const countries = sorted(areas.filter((a) => a.kind === 'country'))
  const cities = sorted(areas.filter((a) => a.kind === 'city'))
  const common = areas.find((a) => a.kind === 'common')
  const active = Object.values(filter).some((v) => (Array.isArray(v) ? v.length > 0 : !!v))
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="絞り込み"
      footer={
        <div className="flex gap-2">
          <button
            type="button"
            disabled={!active}
            onClick={() => onChange({})}
            className="h-12 shrink-0 whitespace-nowrap rounded-[12px] border border-line px-4 font-semibold text-ink active:bg-subtle disabled:text-muted/60"
          >
            全て解除
          </button>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-12 min-w-0 flex-1 whitespace-nowrap rounded-[12px] bg-rail font-bold text-white active:bg-rail-dark"
          >
            <span className="font-num tabular-nums">{matchCount}</span>件の支出を見る
          </button>
        </div>
      }
    >
      <p className="text-[13px] text-muted">同じ種類の中は「どれか」、種類どうしは「かつ」で絞ります。</p>
      <div className="divide-y divide-line">
        <Group title="国">
          {countries.map((a) => (
            <Opt key={a.id} on={has('countryIds', a.id)} onClick={() => tog('countryIds', a.id)}>
              {a.flag ? `${a.flag} ` : ''}
              {a.name}
            </Opt>
          ))}
          {common && (
            <Opt on={has('countryIds', common.id)} onClick={() => tog('countryIds', common.id)}>
              {common.flag ? `${common.flag} ` : ''}
              {common.name}
            </Opt>
          )}
          <Opt on={has('countryIds', UNCLASSIFIED)} onClick={() => tog('countryIds', UNCLASSIFIED)}>
            未分類
          </Opt>
        </Group>
        {cities.length > 0 && (
          <Group title="都市">
            {cities.map((a) => (
              <Opt key={a.id} on={has('cityIds', a.id)} onClick={() => tog('cityIds', a.id)}>
                {a.name}
              </Opt>
            ))}
          </Group>
        )}
        <Group title="カテゴリ">
          {sorted(categories).map((c) => (
            <Opt key={c.id} dot={c.color} on={has('categoryIds', c.id)} onClick={() => tog('categoryIds', c.id)}>
              {c.emoji ? `${c.emoji} ` : ''}
              {c.name}
            </Opt>
          ))}
          <Opt on={has('categoryIds', UNCLASSIFIED)} onClick={() => tog('categoryIds', UNCLASSIFIED)}>
            未分類
          </Opt>
        </Group>
        {tags.length > 0 && (
          <Group title="タグ">
            {sorted(tags).map((t) => (
              <Opt key={t.id} on={has('tagIds', t.id)} onClick={() => tog('tagIds', t.id)}>
                {t.emoji ? `${t.emoji} ` : '#'}
                {t.name}
              </Opt>
            ))}
            <Opt on={has('tagIds', UNCLASSIFIED)} onClick={() => tog('tagIds', UNCLASSIFIED)}>
              タグなし
            </Opt>
          </Group>
        )}
        <Group title="支払った人">
          {members.map((m) => (
            <Opt key={m.id} on={has('payerIds', m.id)} onClick={() => tog('payerIds', m.id)}>
              {m.name}
            </Opt>
          ))}
        </Group>
        <Group title="決済方法">
          {METHODS.map((m) => (
            <Opt key={m.v} on={has('methods', m.v)} onClick={() => tog('methods', m.v)}>
              {m.label}
            </Opt>
          ))}
        </Group>
        <section className="py-3">
          <h3 className="mb-2 text-[13px] font-bold tracking-wider text-muted">期間</h3>
          <div className="flex items-center gap-2">
            <input
              type="date"
              aria-label="開始日"
              value={filter.dateFrom ?? ''}
              max={filter.dateTo ?? undefined}
              onChange={(e) => onChange({ ...filter, dateFrom: e.target.value || null })}
              className="h-11 min-w-0 flex-1 rounded-[10px] border border-line bg-surface px-3 font-num"
            />
            <span className="text-muted">〜</span>
            <input
              type="date"
              aria-label="終了日"
              value={filter.dateTo ?? ''}
              min={filter.dateFrom ?? undefined}
              onChange={(e) => onChange({ ...filter, dateTo: e.target.value || null })}
              className="h-11 min-w-0 flex-1 rounded-[10px] border border-line bg-surface px-3 font-num"
            />
          </div>
        </section>
      </div>
    </Sheet>
  )
}
