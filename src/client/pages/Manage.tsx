import { Archive, ArchiveRestore, ChevronDown, ChevronLeft, ChevronUp, Pencil, Plus } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'wouter'
import type { Area, Category, Tag } from '@shared/types'
import { AreaCreateSheet } from '@/components/AreaSheet'
import { ColorSwatches, errorText } from '@/components/CategorySheet'
import { EmptyState, ErrorBox, PageHeader, Segmented } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Sheet } from '@/components/ui/dialog'
import { Input, Label } from '@/components/ui/input'
import { useLoaded } from '@/lib/store'
import { cn } from '@/lib/utils'

type Tab = 'area' | 'category' | 'tag'

export function ManagePage() {
  const [tab, setTab] = useState<Tab>('area')
  return (
    <>
      <PageHeader
        title="分類の管理"
        back={
          <Link href="/settings" className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink active:bg-subtle" aria-label="戻る">
            <ChevronLeft className="h-6 w-6" />
          </Link>
        }
      />
      <main className="mx-auto max-w-md space-y-4 px-4 pb-16 pt-1">
        <Segmented
          value={tab}
          options={[
            { value: 'area', label: 'エリア' },
            { value: 'category', label: 'カテゴリ' },
            { value: 'tag', label: 'タグ' },
          ]}
          onChange={setTab}
        />
        {tab === 'area' && <AreaManager />}
        {tab === 'category' && <CategoryManager />}
        {tab === 'tag' && <TagManager />}
      </main>
    </>
  )
}

// ---------- 共通部品 ----------

function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted active:bg-subtle disabled:opacity-25"
    >
      {children}
    </button>
  )
}

/** 並べ替え（上下ボタン）＋ 本体タップで編集 */
function ManageRow({
  index,
  count,
  onMove,
  onEdit,
  busy,
  indent,
  children,
}: {
  index: number
  count: number
  onMove: (dir: -1 | 1) => void
  onEdit: () => void
  busy: boolean
  indent?: boolean
  children: ReactNode
}) {
  return (
    <li className={cn('flex items-center gap-0.5 pr-1', indent ? 'bg-paper/40 pl-4' : 'pl-1')}>
      <div className="flex shrink-0">
        <IconButton label="上へ" disabled={busy || index === 0} onClick={() => onMove(-1)}>
          <ChevronUp className="h-5 w-5" />
        </IconButton>
        <IconButton label="下へ" disabled={busy || index === count - 1} onClick={() => onMove(1)}>
          <ChevronDown className="h-5 w-5" />
        </IconButton>
      </div>
      <button type="button" onClick={onEdit} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-[10px] px-2 text-left active:bg-paper">
        <div className="min-w-0 flex-1">{children}</div>
        <Pencil className="h-4 w-4 shrink-0 text-muted" aria-hidden />
        <span className="sr-only">編集</span>
      </button>
    </li>
  )
}

function ListCard({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface">{children}</ul>
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="outline" className="w-full" onClick={onClick}>
      <Plus className="mr-1 h-4 w-4" />
      {label}
    </Button>
  )
}

function ArchivedBlock<T extends { id: string }>({ items, render }: { items: T[]; render: (item: T) => ReactNode }) {
  const [open, setOpen] = useState(false)
  if (items.length === 0) return null
  return (
    <section>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center gap-1 px-1 text-[13px] font-semibold text-muted"
      >
        {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        アーカイブ済み（{items.length}）
      </button>
      {open && (
        <ListCard>
          {items.map((it) => (
            <li key={it.id}>{render(it)}</li>
          ))}
        </ListCard>
      )}
    </section>
  )
}

function ArchivedRow({ children, onRestore, busy }: { children: ReactNode; onRestore: () => void; busy: boolean }) {
  return (
    <div className="flex min-h-14 items-center gap-2 px-3 text-muted">
      <div className="min-w-0 flex-1">{children}</div>
      <button
        type="button"
        disabled={busy}
        onClick={onRestore}
        className="flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 text-[13px] font-bold text-rail active:bg-rail-soft disabled:opacity-50"
      >
        <ArchiveRestore className="h-4 w-4" />
        元に戻す
      </button>
    </div>
  )
}

/** 名称・絵文字（国旗）・補足・色・アーカイブの編集シート。作成にも使う */
interface EditTarget {
  title: string
  name: string
  /** 空文字なら絵文字欄を出さない（都市） */
  emojiLabel: string
  emoji: string
  emojiPlaceholder: string
  /** undefined なら色欄なし。空文字は「自動」（作成時） */
  color?: string
  /** undefined なら補足欄なし */
  note?: string
  archived: boolean
  canArchive: boolean
  archiveHint?: string
  save: (v: { name: string; emoji: string; color: string | null; note: string }) => Promise<void>
  setArchived: (archived: boolean) => Promise<void>
}

function EditSheet({ target, onClose }: { target: EditTarget | null; onClose: () => void }) {
  const [shown, setShown] = useState<EditTarget | null>(target)
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('')
  const [color, setColor] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 新しい target が来たら入力を差し替える（閉じるアニメ中は直前の内容を残す）
  if (target && target !== shown) {
    setShown(target)
    setName(target.name)
    setEmoji(target.emoji)
    setColor(target.color || null)
    setNote(target.note ?? '')
    setBusy(false)
    setError(null)
  }

  const t = target ?? shown
  async function run(fn: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await fn()
      onClose()
    } catch (e) {
      setError(errorText(e, '保存できませんでした。もう一度試してください'))
    } finally {
      setBusy(false)
    }
  }
  const submit = () => {
    if (t && name.trim()) void run(() => t.save({ name: name.trim(), emoji: emoji.trim(), color, note: note.trim() }))
  }

  return (
    <Sheet
      open={!!target}
      onOpenChange={(o) => !o && onClose()}
      title={t?.title ?? ''}
      footer={
        t && (
          <Button size="lg" className="w-full" disabled={busy || !name.trim()} onClick={submit}>
            {busy ? '保存中…' : '保存する'}
          </Button>
        )
      }
    >
      {t && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <div className="flex gap-2">
            {t.emojiLabel && (
              <div className="w-20 shrink-0">
                <Label htmlFor="m-emoji">{t.emojiLabel}</Label>
                <Input id="m-emoji" value={emoji} maxLength={8} placeholder={t.emojiPlaceholder} className="text-center text-xl" onChange={(e) => setEmoji(e.target.value)} />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <Label htmlFor="m-name">名称</Label>
              <Input id="m-name" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} />
            </div>
          </div>
          {t.note !== undefined && (
            <div>
              <Label htmlFor="m-note">補足（任意）</Label>
              <Input id="m-note" value={note} maxLength={60} placeholder="例: 周辺を含む" onChange={(e) => setNote(e.target.value)} />
            </div>
          )}
          {t.color !== undefined && (
            <div>
              <Label>色</Label>
              <ColorSwatches value={color} allowAuto={t.color === ''} onChange={setColor} />
            </div>
          )}
          {error && (
            <p className="text-sm text-pay" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
          {t.canArchive && (
            <div className="border-t border-line pt-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(() => t.setArchived(!t.archived))}
                className="flex min-h-11 items-center gap-2 text-[15px] font-semibold text-pay active:opacity-70 disabled:opacity-50"
              >
                {t.archived ? <ArchiveRestore className="h-5 w-5" /> : <Archive className="h-5 w-5" />}
                {t.archived ? 'アーカイブを解除する' : 'アーカイブする'}
              </button>
              {t.archiveHint && <p className="mt-1 text-[13px] text-muted">{t.archiveHint}</p>}
            </div>
          )}
        </form>
      )}
    </Sheet>
  )
}

/** 失敗しても画面を壊さず、メッセージを出す */
function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function run(fn: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(errorText(e, '操作できませんでした。通信を確認してもう一度試してください'))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

function moved<T extends { id: string }>(list: T[], i: number, dir: -1 | 1): string[] {
  const ids = list.map((x) => x.id)
  const j = i + dir
  ;[ids[i], ids[j]] = [ids[j], ids[i]]
  return ids
}

// ---------- エリア ----------

function AreaManager() {
  const { state, classification } = useLoaded()
  const act = useAction()
  const [adding, setAdding] = useState(false)
  const [edit, setEdit] = useState<EditTarget | null>(null)

  const top = useMemo(
    () => state.areas.filter((a) => a.parentId === null && !a.archivedAt).sort((a, b) => a.sortOrder - b.sortOrder),
    [state.areas],
  )
  const citiesOf = (id: string) => state.areas.filter((a) => a.parentId === id && !a.archivedAt).sort((a, b) => a.sortOrder - b.sortOrder)
  const archived = state.areas.filter((a) => a.archivedAt && a.kind !== 'common')
  const flagOf = (a: Area) => (a.kind === 'city' ? state.areas.find((x) => x.id === a.parentId)?.flag : a.flag)

  function openEdit(a: Area) {
    const isCity = a.kind === 'city'
    setEdit({
      title: isCity ? '都市を編集' : a.kind === 'country' ? '国を編集' : '共通・移動を編集',
      name: a.name,
      emoji: isCity ? '' : (a.flag ?? ''),
      emojiLabel: isCity ? '' : '国旗',
      emojiPlaceholder: '🇮🇹',
      note: isCity ? (a.note ?? '') : undefined,
      archived: !!a.archivedAt,
      canArchive: a.kind !== 'common',
      archiveHint:
        a.kind === 'country'
          ? '国をアーカイブすると、その国の都市も候補から外れます。過去の支出や集計には残ります。'
          : '候補から外れます。過去の支出や集計には残ります。',
      save: async (v) => {
        await classification.updateArea(a.id, {
          name: v.name,
          ...(isCity ? { note: v.note ? v.note : null } : { flag: v.emoji || null }),
        })
      },
      setArchived: (archived) => classification.setAreaArchived(a.id, archived),
    })
  }

  const nothing = state.areas.filter((a) => a.kind !== 'common').length === 0

  function areaRow(a: Area, i: number, list: Area[], indent: boolean) {
    return (
      <ManageRow
        key={a.id}
        index={i}
        count={list.length}
        busy={act.busy}
        indent={indent}
        onMove={(d) => void act.run(() => classification.reorderAreas(moved(list, i, d)))}
        onEdit={() => openEdit(a)}
      >
        <p className="truncate font-semibold">
          {a.kind !== 'city' && <span className="mr-1.5">{a.flag}</span>}
          {a.name}
        </p>
        {a.note && <p className="truncate text-xs text-muted">{a.note}</p>}
      </ManageRow>
    )
  }

  return (
    <div className="space-y-4">
      {act.error && <ErrorBox message={act.error} />}
      {nothing && <EmptyState title="エリアがまだありません" hint="下のボタンから国と都市を追加できます。" />}
      {top.length > 0 && (
        <ListCard>
          {top.map((a, i) => (
            <li key={a.id}>
              <ul className="divide-y divide-line">
                {areaRow(a, i, top, false)}
                {a.kind === 'country' && citiesOf(a.id).map((c, ci, cs) => areaRow(c, ci, cs, true))}
              </ul>
            </li>
          ))}
        </ListCard>
      )}
      <AddButton label="都市を追加（国も追加できます）" onClick={() => setAdding(true)} />
      <ArchivedBlock
        items={archived}
        render={(a) => (
          <ArchivedRow busy={act.busy} onRestore={() => void act.run(() => classification.setAreaArchived(a.id, false))}>
            <p className="truncate font-semibold">
              {flagOf(a)} {a.name}
            </p>
          </ArchivedRow>
        )}
      />
      <AreaCreateSheet open={adding} onClose={() => setAdding(false)} onCreated={() => undefined} />
      <EditSheet target={edit} onClose={() => setEdit(null)} />
    </div>
  )
}

// ---------- カテゴリ ----------

function CategoryManager() {
  const { state, classification } = useLoaded()
  const act = useAction()
  const [edit, setEdit] = useState<EditTarget | null>(null)
  const active = useMemo(() => state.categories.filter((c) => !c.archivedAt).sort((a, b) => a.sortOrder - b.sortOrder), [state.categories])
  const archived = state.categories.filter((c) => c.archivedAt)

  function openEdit(c: Category) {
    setEdit({
      title: 'カテゴリを編集',
      name: c.name,
      emoji: c.emoji ?? '',
      emojiLabel: '絵文字',
      emojiPlaceholder: '🍴',
      color: c.color,
      archived: !!c.archivedAt,
      canArchive: true,
      archiveHint: '新しい支出の候補から外れます。過去の支出や集計には残ります。',
      save: async (v) => {
        await classification.updateCategory(c.id, { name: v.name, emoji: v.emoji || null, ...(v.color ? { color: v.color } : {}) })
      },
      setArchived: (a) => classification.setCategoryArchived(c.id, a),
    })
  }
  function openCreate() {
    setEdit({
      title: 'カテゴリを追加',
      name: '',
      emoji: '',
      emojiLabel: '絵文字',
      emojiPlaceholder: '🍴',
      color: '',
      archived: false,
      canArchive: false,
      save: async (v) => {
        await classification.createCategory({ name: v.name, emoji: v.emoji || null, color: v.color })
      },
      setArchived: async () => undefined,
    })
  }

  return (
    <div className="space-y-4">
      {act.error && <ErrorBox message={act.error} />}
      {active.length === 0 && <EmptyState title="カテゴリがまだありません" hint="食費・交通費など、自由に作れます。支出の登録画面からも追加できます。" />}
      {active.length > 0 && (
        <ListCard>
          {active.map((c, i) => (
            <ManageRow
              key={c.id}
              index={i}
              count={active.length}
              busy={act.busy}
              onMove={(d) => void act.run(() => classification.reorderCategories(moved(active, i, d)))}
              onEdit={() => openEdit(c)}
            >
              <p className="flex items-center gap-2 truncate font-semibold">
                <span className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ background: c.color }} aria-hidden />
                {c.emoji && <span aria-hidden>{c.emoji}</span>}
                <span className="truncate">{c.name}</span>
              </p>
            </ManageRow>
          ))}
        </ListCard>
      )}
      <AddButton label="カテゴリを追加" onClick={openCreate} />
      <ArchivedBlock
        items={archived}
        render={(c) => (
          <ArchivedRow busy={act.busy} onRestore={() => void act.run(() => classification.setCategoryArchived(c.id, false))}>
            <p className="flex items-center gap-2 truncate font-semibold">
              <span className="inline-block h-3 w-3 shrink-0 rounded-full opacity-60" style={{ background: c.color }} aria-hidden />
              {c.emoji} {c.name}
            </p>
          </ArchivedRow>
        )}
      />
      <EditSheet target={edit} onClose={() => setEdit(null)} />
    </div>
  )
}

// ---------- タグ ----------

function TagManager() {
  const { state, classification } = useLoaded()
  const act = useAction()
  const [edit, setEdit] = useState<EditTarget | null>(null)
  const active = useMemo(() => state.tags.filter((t) => !t.archivedAt).sort((a, b) => a.sortOrder - b.sortOrder), [state.tags])
  const archived = state.tags.filter((t) => t.archivedAt)

  function openEdit(tg: Tag) {
    setEdit({
      title: 'タグを編集',
      name: tg.name,
      emoji: tg.emoji ?? '',
      emojiLabel: '絵文字',
      emojiPlaceholder: '🎄',
      archived: !!tg.archivedAt,
      canArchive: true,
      archiveHint: '新しい支出の候補から外れます。過去の支出には残ります。',
      save: async (v) => {
        await classification.updateTag(tg.id, { name: v.name, emoji: v.emoji || null })
      },
      setArchived: (a) => classification.setTagArchived(tg.id, a),
    })
  }
  function openCreate() {
    setEdit({
      title: 'タグを追加',
      name: '',
      emoji: '',
      emojiLabel: '絵文字',
      emojiPlaceholder: '🎄',
      archived: false,
      canArchive: false,
      save: async (v) => {
        await classification.createTag({ name: v.name, emoji: v.emoji || null })
      },
      setArchived: async () => undefined,
    })
  }

  return (
    <div className="space-y-4">
      {act.error && <ErrorBox message={act.error} />}
      {active.length === 0 && <EmptyState title="タグがまだありません" hint="「クリスマスマーケット」「お土産」など、支出にあとから横断で付けられます。" />}
      {active.length > 0 && (
        <ListCard>
          {active.map((tg, i) => (
            <ManageRow
              key={tg.id}
              index={i}
              count={active.length}
              busy={act.busy}
              onMove={(d) => void act.run(() => classification.reorderTags(moved(active, i, d)))}
              onEdit={() => openEdit(tg)}
            >
              <p className="truncate font-semibold">
                {tg.emoji ? `${tg.emoji} ` : '#'}
                {tg.name}
              </p>
            </ManageRow>
          ))}
        </ListCard>
      )}
      <AddButton label="タグを追加" onClick={openCreate} />
      <ArchivedBlock
        items={archived}
        render={(tg) => (
          <ArchivedRow busy={act.busy} onRestore={() => void act.run(() => classification.setTagArchived(tg.id, false))}>
            <p className="truncate font-semibold">
              {tg.emoji ? `${tg.emoji} ` : '#'}
              {tg.name}
            </p>
          </ArchivedRow>
        )}
      />
      <EditSheet target={edit} onClose={() => setEdit(null)} />
    </div>
  )
}
