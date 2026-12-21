import { Plus, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { nameKey } from '@shared/classification'
import type { Area, Category, Tag } from '@shared/types'
import { Input } from '@/components/ui/input'
import { useLoaded } from '@/lib/store'
import { sortCategoriesByUsage, sortTagsByRecent } from '@/lib/classifyPrefs'
import { cn } from '@/lib/utils'
import { AreaCreateSheet } from './AreaSheet'
import { CategoryCreateSheet, errorText } from './CategorySheet'

const chipBase = 'inline-flex min-h-11 max-w-full items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[15px] font-semibold transition'
const chipOn = 'border-rail bg-rail text-white'
const chipOff = 'border-line bg-surface text-ink active:bg-subtle'
const chipAdd = 'border-dashed border-rail/50 bg-transparent text-rail active:bg-rail-soft'

/** カテゴリの小さな印（色の点＋絵文字） */
export function CategoryMark({ category, className }: { category: Pick<Category, 'emoji' | 'color'>; className?: string }) {
  return (
    <span aria-hidden className={cn('inline-flex shrink-0 items-center', className)}>
      {category.emoji ? (
        <span>{category.emoji}</span>
      ) : (
        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: category.color }} />
      )}
    </span>
  )
}

export function CategoryChips({ value, onChange }: { value: string | null; onChange: (id: string) => void }) {
  const { state } = useLoaded()
  const [adding, setAdding] = useState(false)
  const list = useMemo(() => sortCategoriesByUsage(state.categories, state.expenses, value), [state.categories, state.expenses, value])
  return (
    <>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="カテゴリ">
        {list.map((c) => {
          const on = value === c.id
          return (
            <button key={c.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(c.id)} className={cn(chipBase, on ? chipOn : chipOff)}>
              <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/70" style={{ background: c.color }} aria-hidden />
              {c.emoji && <span aria-hidden>{c.emoji}</span>}
              <span className="truncate">{c.name}</span>
              {c.archivedAt && <span className="text-xs font-normal opacity-70">（アーカイブ済み）</span>}
            </button>
          )
        })}
        <button type="button" onClick={() => setAdding(true)} className={cn(chipBase, chipAdd)}>
          <Plus className="h-4 w-4" />
          追加
        </button>
      </div>
      <CategoryCreateSheet open={adding} onClose={() => setAdding(false)} onCreated={(c) => onChange(c.id)} />
    </>
  )
}

/** 選択候補の並び: 国の順に、その都市。最後に共通・移動。アーカイブ済みは選択中のものだけ残す */
export function orderedSelectableAreas(areas: readonly Area[], selectedId: string | null): Area[] {
  const visible = (a: Area) => !a.archivedAt || a.id === selectedId
  const countries = areas.filter((a) => a.kind === 'country').sort((a, b) => a.sortOrder - b.sortOrder)
  const out: Area[] = []
  for (const c of countries) {
    out.push(...areas.filter((a) => a.kind === 'city' && a.parentId === c.id && visible(a)).sort((a, b) => a.sortOrder - b.sortOrder))
  }
  out.push(...areas.filter((a) => a.kind === 'common' && visible(a)))
  return out
}

export function AreaChips({
  value,
  onChange,
  clearable = true,
}: {
  value: string | null
  onChange: (id: string | null) => void
  /** 選択中をもう一度タップで未選択に戻せる */
  clearable?: boolean
}) {
  const { state } = useLoaded()
  const [adding, setAdding] = useState(false)
  const list = useMemo(() => orderedSelectableAreas(state.areas, value), [state.areas, value])
  const common = list.find((a) => a.kind === 'common')
  const countries = useMemo(
    () =>
      state.areas
        .filter((a) => a.kind === 'country' && (!a.archivedAt || list.some((c) => c.parentId === a.id)))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [state.areas, list],
  )
  const selected = list.find((a) => a.id === value)
  const groupOf = (a: Area | undefined) => (a ? (a.kind === 'city' ? a.parentId : a.id) : null)

  // 1行目で開いている国（または共通・移動）。選択が変わったらその国を開く。国の切り替えだけでは値を変えない
  const [openId, setOpenId] = useState<string | null>(() => groupOf(selected) ?? countries[0]?.id ?? null)
  const [prevValue, setPrevValue] = useState(value)
  if (value !== prevValue) {
    setPrevValue(value)
    const g = groupOf(selected)
    if (g) setOpenId(g)
  }
  const cities = list.filter((a) => a.kind === 'city' && a.parentId === openId)
  const soft = 'border-rail bg-rail-soft text-rail'

  return (
    <>
      <div role="radiogroup" aria-label="エリア" className="space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {countries.map((c) => {
            const isOpen = openId === c.id
            const holds = selected?.parentId === c.id
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={isOpen}
                aria-label={c.name}
                onClick={() => setOpenId(c.id)}
                className={cn(chipBase, 'px-3', holds ? chipOn : isOpen ? soft : chipOff)}
              >
                {c.flag && <span aria-hidden>{c.flag}</span>}
                {(isOpen || !c.flag) && <span className="truncate">{c.name}</span>}
              </button>
            )
          })}
          {common && (
            <button
              type="button"
              role="radio"
              aria-checked={value === common.id}
              aria-label={common.name}
              onClick={() => {
                setOpenId(common.id)
                onChange(value === common.id && clearable ? null : common.id)
              }}
              className={cn(chipBase, 'px-3', value === common.id ? chipOn : openId === common.id ? soft : chipOff)}
            >
              <span aria-hidden>{common.flag ?? '🌍'}</span>
              {(value === common.id || openId === common.id) && <span className="truncate">{common.name}</span>}
            </button>
          )}
          <button type="button" onClick={() => setAdding(true)} aria-label="都市を追加" className={cn(chipBase, chipAdd, 'w-11 justify-center px-0')}>
            <Plus className="h-4 w-4" />
          </button>
        </div>
        {cities.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {cities.map((a) => {
              const on = value === a.id
              return (
                <button
                  key={a.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => onChange(on && clearable ? null : a.id)}
                  className={cn(chipBase, on ? chipOn : chipOff)}
                >
                  <span className="truncate">{a.name}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>
      {selected?.note && (
        <p className="mt-1.5 text-xs text-muted">
          {selected.name}: {selected.note}
        </p>
      )}
      <AreaCreateSheet open={adding} onClose={() => setAdding(false)} onCreated={(a) => onChange(a.id)} />
    </>
  )
}

export function TagPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const { state, classification } = useLoaded()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  // 開いたら固定ボタンの下に隠れないよう、パネルを画面内へ寄せる
  useEffect(() => {
    if (open) panelRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [open])

  const byId = new Map(state.tags.map((t) => [t.id, t]))
  const selected = value.map((id) => byId.get(id)).filter((t): t is Tag => !!t)
  const candidates = useMemo(() => sortTagsByRecent(state.tags, value), [state.tags, value])
  const key = nameKey(q)
  const filtered = key ? candidates.filter((t) => nameKey(t.name).includes(key)) : candidates
  const exact = state.tags.some((t) => nameKey(t.name) === key)

  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])

  async function create() {
    const name = q.trim()
    if (!name || busy) return
    const dup = state.tags.find((t) => nameKey(t.name) === nameKey(name))
    if (dup) {
      if (!dup.archivedAt && !value.includes(dup.id)) onChange([...value, dup.id])
      setQ('')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const t = await classification.createTag({ name })
      onChange([...value, t.id])
      setQ('')
    } catch (e) {
      setError(errorText(e, 'タグの追加に失敗しました'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {selected.map((t) => (
          <button key={t.id} type="button" onClick={() => toggle(t.id)} className={cn(chipBase, chipOn)} aria-label={`${t.name} を外す`}>
            <span className="truncate">
              {t.emoji ? `${t.emoji} ` : '#'}
              {t.name}
            </span>
            <X className="h-3.5 w-3.5 shrink-0" />
          </button>
        ))}
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className={cn(chipBase, chipAdd)}>
          <Plus className="h-4 w-4" />
          {open ? '閉じる' : 'タグを追加'}
        </button>
      </div>
      {open && (
        <div ref={panelRef} className="mt-2 scroll-mb-28 space-y-2 rounded-[14px] border border-line bg-surface p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input
              aria-label="タグを検索・作成"
              value={q}
              maxLength={20}
              placeholder="検索、または新しいタグ名"
              className="pl-9"
              enterKeyHint="done"
              autoFocus
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void create()
                }
              }}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {filtered
              .filter((t) => !value.includes(t.id))
              .map((t) => (
                <button key={t.id} type="button" onClick={() => toggle(t.id)} className={cn(chipBase, chipOff)}>
                  <span className="truncate">
                    {t.emoji ? `${t.emoji} ` : '#'}
                    {t.name}
                  </span>
                </button>
              ))}
            {q.trim() && !exact && (
              <button type="button" disabled={busy} onClick={() => void create()} className={cn(chipBase, chipAdd)}>
                <Plus className="h-4 w-4" />
                <span className="truncate">「{q.trim()}」を作成</span>
              </button>
            )}
          </div>
          {state.tags.length === 0 && !q.trim() && (
            <p className="text-[13px] text-muted">タグはまだありません。名前を入力して作れます（例: クリスマスマーケット）。</p>
          )}
          {error && <p className="text-sm text-pay">{error}</p>}
        </div>
      )}
    </div>
  )
}
