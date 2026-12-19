import { Plus } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { exchangeStats } from '@shared/calc'
import { formatJpy, formatMoney, formatRate, minorToInput, parseMinor, type ForeignCurrency } from '@shared/money'
import { exchangeInputSchema } from '@shared/schemas'
import type { Exchange } from '@shared/types'
import { EmptyState, ErrorBox, PageHeader, Segmented } from '@/components/common'
import { Collapsible } from '@/components/Collapsible'
import { RowActionSheet, type RowActionTarget } from '@/components/RowActionSheet'
import { WalletPicker } from '@/components/WalletPicker'
import { Button } from '@/components/ui/button'
import { ConfirmDialog, Sheet } from '@/components/ui/dialog'
import { Input, Label } from '@/components/ui/input'
import { api, ApiError } from '@/lib/api'
import { markOwnAction } from '@/lib/completion'
import { setFlash, takeFlashEntry, useScrollToFlash, type FlashEntry } from '@/lib/flash'
import { prefs, useDraft } from '@/lib/prefs'
import { useLoaded } from '@/lib/store'
import { showToast } from '@/lib/toast'
import { useLeaving } from '@/lib/useLeaving'
import { cn, formatDayLong, localDateString } from '@/lib/utils'
import { pressRowClass, useLongPress } from '@/lib/useLongPress'

interface Form {
  id: string
  date: string
  ownerId: string
  /** 取得先。'' は現金 */
  walletId: string
  currency: ForeignCurrency
  jpy: string
  foreign: string
  memo: string
}

function ExchangeRow({
  onTap,
  onLongPress,
  flash,
  children,
}: {
  onTap: () => void
  onLongPress: () => void
  flash?: { created: boolean }
  children: ReactNode
}) {
  const lp = useLongPress(onLongPress)
  return (
    <button
      type="button"
      onClick={onTap}
      {...lp.props}
      data-flash-row={flash ? 'true' : undefined}
      data-created={flash?.created ? 'true' : undefined}
      className={cn('flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left active:bg-paper', pressRowClass(lp.pressing), flash && 'animate-row-flash')}
    >
      {children}
    </button>
  )
}

export function ExchangesPage() {
  const { state, nameOf, loadError, refresh } = useLoaded()
  const sourceName = (id: string | null) => (id ? (state.wallets.find((w) => w.id === id)?.name ?? 'ウォレット') : '現金')
  // 編集シートは閉じるアニメのため一度開いたらマウントしたままにし、open で開閉する。開くたびに key を変えて作り直す
  const [editing, setEditing] = useState<{ target: Exchange | 'new'; key: number } | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  const [sheet, setSheet] = useState<RowActionTarget | null>(null)
  const [flash, setFlashEntry] = useState<FlashEntry | null>(null)
  const leaving = useLeaving()
  useScrollToFlash(flash)
  const openEditor = (target: Exchange | 'new') => {
    setEditing((e) => ({ target, key: (e?.key ?? 0) + 1 }))
    setEditOpen(true)
  }
  const openSheet = (x: Exchange) =>
    setSheet({
      id: x.id,
      deletedMessage: '両替を削除しました',
      title: formatMoney(x.foreignAmount, x.currency),
      summary: (
        <>
          <p className="font-num text-2xl font-bold tabular-nums">{formatJpy(x.jpyPaid)}</p>
          <p className="text-[13px] text-muted">
            <span className="font-num tabular-nums">{formatDayLong(x.date)}</span>・{nameOf(x.ownerId)}・{sourceName(x.sourceWalletId)}・
            <span className="font-num tabular-nums">
              ¥{formatRate(x.jpyPaid, x.foreignAmount)}/{x.currency}
            </span>
          </p>
        </>
      ),
      deletePath: `/api/exchanges/${x.id}?v=${x.version}`,
      onEdit: () => {
        setSheet(null)
        openEditor(x)
      },
    })
  const stats = exchangeStats(state.exchanges)
  const list = [...state.exchanges].sort((a, b) => (a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date)))
  const groups: { date: string; items: Exchange[] }[] = []
  for (const x of list) {
    const last = groups[groups.length - 1]
    if (last && last.date === x.date) last.items.push(x)
    else groups.push({ date: x.date, items: [x] })
  }
  const members = [...state.members].sort((a, b) => a.sortOrder - b.sortOrder)

  return (
    <>
      <PageHeader
        title="両替"
        right={
          <Button size="sm" onClick={() => openEditor('new')}>
            <Plus className="h-4 w-4" />
            追加
          </Button>
        }
      />
      <main className="mx-auto max-w-md space-y-5 px-4 pb-28 pt-1">
        {loadError && <ErrorBox message={loadError} onRetry={() => void refresh()} />}
        <p className="px-1 text-[13px] text-muted">現金・ウォレット払いは、この平均レートで円に換算します。</p>

        <section className="space-y-2">
          {stats.length === 0 ? (
            <EmptyState title="両替履歴がありません" hint="両替を登録すると、現金・ウォレット払いが円に換算されます。" />
          ) : (
            members.flatMap((m) =>
              stats
                .filter((s) => s.ownerId === m.id)
                .map((s) => (
                  <div key={`${s.ownerId}-${s.currency}-${s.walletId ?? 'cash'}`} className="rounded-[14px] border border-line bg-surface p-4">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="min-w-0 truncate text-[15px] font-bold">{m.name}</p>
                      <span className="shrink-0 rounded-md bg-rail-soft px-1.5 py-0.5 font-num text-xs font-semibold leading-4 text-rail">{s.currency}</span>
                      <span className="min-w-0 truncate text-[13px] text-muted">{sourceName(s.walletId)}</span>
                    </div>
                    <p className="mt-1 whitespace-nowrap font-num text-[32px] font-bold leading-tight tracking-[-0.01em] tabular-nums">
                      ¥{formatRate(s.jpyPaid, s.foreignAmount)}
                      <span className="ml-1 text-base font-semibold text-muted">/{s.currency}</span>
                    </p>
                    <p className="text-[13px] text-muted">
                      <span className="font-num tabular-nums">{formatMoney(s.foreignAmount, s.currency)}</span> を{' '}
                      <span className="font-num tabular-nums">{formatJpy(s.jpyPaid)}</span> で取得（
                      <span className="font-num tabular-nums">{s.count}</span>回）
                    </p>
                  </div>
                )),
            )
          )}
        </section>

        {groups.length > 0 && (
          <section>
            <h2 className="mb-2 px-1 text-[15px] font-bold">両替履歴</h2>
            <div className="space-y-4">
              {groups.map((g) => {
                const groupLeaving = g.items.every((x) => leaving.ids.has(x.id))
                return (
                <Collapsible key={g.date} leaving={groupLeaving} onDone={() => void leaving.finish(g.items.map((x) => x.id))}>
                  <h3 className="mb-1.5 px-1 font-num text-[13px] font-semibold text-muted">{formatDayLong(g.date)}</h3>
                  <ul className="divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface">
                    {g.items.map((x) => (
                      <Collapsible as="li" key={x.id} leaving={!groupLeaving && leaving.ids.has(x.id)} onDone={() => void leaving.finish([x.id])}>
                        <ExchangeRow
                          onTap={() => openEditor(x)}
                          onLongPress={() => openSheet(x)}
                          flash={flash?.id === x.id ? { created: flash.created } : undefined}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-num text-base font-semibold tabular-nums">{formatMoney(x.foreignAmount, x.currency)}</p>
                            <p className="flex min-w-0 gap-2 text-[13px] text-muted">
                              <span className="shrink-0 whitespace-nowrap">{nameOf(x.ownerId)}</span>
                              <span className="shrink-0 whitespace-nowrap">{sourceName(x.sourceWalletId)}</span>
                              {x.memo && <span className="min-w-0 truncate">{x.memo}</span>}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="whitespace-nowrap font-num text-base font-semibold tabular-nums">{formatJpy(x.jpyPaid)}</p>
                            <p className="whitespace-nowrap font-num text-[13px] tabular-nums text-muted">
                              ¥{formatRate(x.jpyPaid, x.foreignAmount)}/{x.currency}
                            </p>
                          </div>
                        </ExchangeRow>
                      </Collapsible>
                    ))}
                  </ul>
                </Collapsible>
                )
              })}
            </div>
          </section>
        )}
      </main>

      <RowActionSheet
        target={sheet}
        onClose={() => setSheet(null)}
        onDeleted={(id) => {
          setSheet(null)
          leaving.begin(id)
        }}
      />
      {editing && (
        <ExchangeSheet
          key={editing.key}
          target={editing.target}
          open={editOpen}
          onClose={(saved) => {
            setEditOpen(false)
            if (saved) setFlashEntry(takeFlashEntry())
          }}
          onDeleted={(id) => {
            setEditOpen(false)
            leaving.begin(id)
          }}
        />
      )}
    </>
  )
}

function initialFor(x: Exchange | undefined, viewerId: string): Form {
  if (x) {
    return {
      id: x.id,
      date: x.date,
      ownerId: x.ownerId,
      walletId: x.sourceWalletId ?? '',
      currency: x.currency,
      jpy: String(x.jpyPaid),
      foreign: minorToInput(x.foreignAmount, x.currency),
      memo: x.memo,
    }
  }
  return {
    id: crypto.randomUUID(),
    date: localDateString(),
    ownerId: viewerId,
    walletId: '',
    currency: prefs.getExchangeCurrency(),
    jpy: '',
    foreign: '',
    memo: '',
  }
}

function ExchangeSheet({
  target,
  open,
  onClose,
  onDeleted,
}: {
  target: Exchange | 'new'
  open: boolean
  /** saved: 保存して閉じたとき true（直前に setFlash 済み） */
  onClose: (saved?: boolean) => void
  onDeleted: (id: string) => void
}) {
  const { state, viewerId, refresh } = useLoaded()
  const existing = target === 'new' ? undefined : target
  const draft = useDraft<Form>('tabiwari.draft.exchange', () => initialFor(existing, viewerId), !existing)
  const f = draft.value
  const set = (p: Partial<Form>) => draft.setValue((x) => ({ ...x, ...p }))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<{ message: string; conflict?: boolean } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const jpy = parseMinor(f.jpy, 'JPY')
  const foreign = parseMinor(f.foreign, f.currency)
  const rate = jpy && foreign ? formatRate(jpy, foreign) : null

  async function save() {
    if (saving) return
    setError(null)
    if (!jpy || !foreign) {
      setError({ message: '支払った円と受け取った額を入力してください' })
      return
    }
    const parsed = exchangeInputSchema.safeParse({
      id: f.id,
      ownerId: f.ownerId,
      date: f.date,
      jpyPaid: jpy,
      foreignAmount: foreign,
      currency: f.currency,
      sourceWalletId: f.walletId || null,
      memo: f.memo.trim(),
      ...(existing ? { expectedVersion: existing.version } : {}),
    })
    if (!parsed.success) {
      setError({ message: parsed.error.issues[0]?.message ?? '入力内容を確認してください' })
      return
    }
    setSaving(true)
    try {
      if (existing) await api.put(`/api/exchanges/${existing.id}`, parsed.data)
      else await api.post('/api/exchanges', parsed.data)
      markOwnAction()
      prefs.setExchangeCurrency(f.currency)
      draft.clear()
      // 先にシートを閉じ、行が現れるタイミングで強調が始まるようにする
      setFlash(f.id, !existing)
      onClose(true)
      await refresh()
    } catch (e) {
      const err = e instanceof ApiError ? e : null
      setError({ message: err?.message ?? '保存できませんでした。もう一度試してください', conflict: err?.code === 'CONFLICT' })
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!existing) return
    setSaving(true)
    try {
      await api.del(`/api/exchanges/${existing.id}?v=${existing.version}`)
      showToast('両替を削除しました')
      setConfirmDelete(false)
      onDeleted(existing.id)
    } catch (e) {
      setConfirmDelete(false)
      const err = e instanceof ApiError ? e : null
      setError({ message: err?.message ?? '削除できませんでした。もう一度試してください', conflict: err?.code === 'CONFLICT' })
    } finally {
      setSaving(false)
    }
  }

  const footer = (
    <div className="space-y-2">
      {error && (
        <div>
          <ErrorBox message={error.message} />
          {error.conflict && (
            <Button variant="outline" className="mt-2 w-full" onClick={() => void refresh().then(() => onClose())}>
              最新の内容を読み込んで閉じる
            </Button>
          )}
        </div>
      )}
      <Button size="lg" className="w-full" disabled={saving} onClick={() => void save()}>
        {saving ? '保存中…' : existing ? '更新する' : '登録する'}
      </Button>
      {existing && (
        <Button variant="ghost" className="w-full text-pay active:bg-pay-soft" disabled={saving} onClick={() => setConfirmDelete(true)}>
          削除する
        </Button>
      )}
    </div>
  )

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()} title={existing ? '両替を編集' : '両替を追加'} footer={footer}>
      <div className="space-y-4">
        <div>
          <Label>通貨</Label>
          <Segmented
            value={f.currency}
            options={[
              { value: 'EUR', label: 'EUR €' },
              { value: 'CZK', label: 'CZK Kč' },
            ]}
            onChange={(currency) => set({ currency })}
          />
        </div>
        <div>
          <Label htmlFor="xjpy">支払った円（手数料込み）</Label>
          <Input id="xjpy" inputMode="numeric" className="font-num text-lg tabular-nums" placeholder="例: 30000" value={f.jpy} onChange={(e) => set({ jpy: e.target.value })} />
        </div>
        <div>
          <Label htmlFor="xforeign">受け取った額（{f.currency}）</Label>
          <Input id="xforeign" inputMode="decimal" className="font-num text-lg tabular-nums" placeholder="例: 165.00" value={f.foreign} onChange={(e) => set({ foreign: e.target.value })} />
        </div>
        <div className={cn('flex items-center justify-between gap-3 rounded-[10px] px-3 py-2.5', rate ? 'bg-rail-soft text-rail' : 'bg-subtle text-muted')}>
          <span className="whitespace-nowrap text-[13px] font-semibold">実質レート</span>
          <span className="min-w-0 truncate font-num text-xl font-bold tabular-nums">{rate ? `¥${rate} /${f.currency}` : '—'}</span>
        </div>
        <div>
          <Label>誰の両替</Label>
          <Segmented value={f.ownerId} options={state.members.map((m) => ({ value: m.id, label: m.name }))} onChange={(ownerId) => set({ ownerId })} />
        </div>
        <div>
          <Label>取得先</Label>
          <WalletPicker includeCash value={f.walletId || null} onChange={(id) => set({ walletId: id ?? '' })} />
          <p className="mt-1.5 text-[13px] text-muted">ウォレットからATMで引き出した現金は、両替として登録しません。</p>
        </div>
        <div>
          <Label htmlFor="xdate">両替日</Label>
          <Input id="xdate" type="date" className="appearance-none text-left" value={f.date} onChange={(e) => set({ date: e.target.value })} />
        </div>
        <div>
          <Label htmlFor="xmemo">メモ（任意）</Label>
          <Input id="xmemo" maxLength={200} placeholder="例: ウィーン空港" value={f.memo} onChange={(e) => set({ memo: e.target.value })} />
        </div>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="この両替を削除しますか？"
        message="該当する現金・ウォレット払いの円換算も再計算されます。"
        confirmLabel="削除する"
        busy={saving}
        onConfirm={() => void remove()}
      />
    </Sheet>
  )
}
