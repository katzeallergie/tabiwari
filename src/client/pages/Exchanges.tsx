import { Plus } from 'lucide-react'
import { useState } from 'react'
import { exchangeStats } from '@shared/calc'
import { formatJpy, formatMoney, formatRate, minorToInput, parseMinor, type ForeignCurrency } from '@shared/money'
import { exchangeInputSchema } from '@shared/schemas'
import type { Exchange } from '@shared/types'
import { EmptyState, ErrorBox, PageHeader, Segmented } from '@/components/common'
import { WalletPicker } from '@/components/WalletPicker'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ConfirmDialog, Sheet } from '@/components/ui/dialog'
import { Input, Label } from '@/components/ui/input'
import { api, ApiError } from '@/lib/api'
import { prefs, useDraft } from '@/lib/prefs'
import { useLoaded } from '@/lib/store'
import { cn, formatDay, localDateString } from '@/lib/utils'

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

export function ExchangesPage() {
  const { state, nameOf, loadError, refresh } = useLoaded()
  const sourceName = (id: string | null) => (id ? (state.wallets.find((w) => w.id === id)?.name ?? 'ウォレット') : '現金')
  const [editing, setEditing] = useState<Exchange | 'new' | null>(null)
  const stats = exchangeStats(state.exchanges)
  const list = [...state.exchanges].sort((a, b) => (a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date)))
  const members = [...state.members].sort((a, b) => a.sortOrder - b.sortOrder)

  return (
    <>
      <PageHeader
        title="両替"
        right={
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus className="h-4 w-4" />
            追加
          </Button>
        }
      />
      <main className="mx-auto max-w-md space-y-4 p-4 pb-28">
        {loadError && <ErrorBox message={loadError} onRetry={() => void refresh()} />}
        <p className="rounded-xl bg-slate-100 p-3 text-xs text-slate-600">
          現金・ウォレット払いの円換算に使う、メンバー別・通貨別・取得先（現金／ウォレット）別の加重平均レート（日本円支払総額 ÷ 外貨受取総額）です。両替・チャージ自体は支出に含まれません。
        </p>

        <section className="space-y-2">
          {stats.length === 0 ? (
            <EmptyState title="両替履歴がありません" hint="現金・ウォレットの支出は、両替を登録すると円換算されます" />
          ) : (
            members.flatMap((m) =>
              stats
                .filter((s) => s.ownerId === m.id)
                .map((s) => (
                  <Card key={`${s.ownerId}-${s.currency}-${s.walletId ?? 'cash'}`} className="p-3">
                    <div className="flex items-baseline justify-between">
                      <p className="font-bold">
                        {m.name} · {s.currency} · {sourceName(s.walletId)}
                      </p>
                      <p className="text-xl font-extrabold tabular-nums text-brand-700">¥{formatRate(s.jpyPaid, s.foreignAmount)}</p>
                    </div>
                    <p className="text-xs text-slate-500">
                      取得 {formatMoney(s.foreignAmount, s.currency)} ／ 支払 {formatJpy(s.jpyPaid)} ／ {s.count}回 — 加重平均（円/{s.currency}）
                    </p>
                  </Card>
                )),
            )
          )}
        </section>

        {list.length > 0 && (
          <section>
            <h2 className="mb-2 px-1 text-sm font-bold text-slate-500">両替履歴</h2>
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
              {list.map((x) => (
                <li key={x.id}>
                  <button type="button" onClick={() => setEditing(x)} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-slate-50">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">
                        {formatJpy(x.jpyPaid)} → {formatMoney(x.foreignAmount, x.currency)}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {formatDay(x.date)} · {nameOf(x.ownerId)} · {sourceName(x.sourceWalletId)}
                        {x.memo && ` · ${x.memo}`}
                      </p>
                    </div>
                    <p className="shrink-0 text-sm font-bold tabular-nums text-slate-600">¥{formatRate(x.jpyPaid, x.foreignAmount)}</p>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>

      {editing && <ExchangeSheet key={editing === 'new' ? 'new' : editing.id} target={editing} onClose={() => setEditing(null)} />}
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

function ExchangeSheet({ target, onClose }: { target: Exchange | 'new'; onClose: () => void }) {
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
      setError({ message: '日本円の支払額と、受け取った外貨の金額を入力してください' })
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
      prefs.setExchangeCurrency(f.currency)
      draft.clear()
      await refresh()
      onClose()
    } catch (e) {
      const err = e instanceof ApiError ? e : null
      setError({ message: err?.message ?? '保存に失敗しました', conflict: err?.code === 'CONFLICT' })
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!existing) return
    setSaving(true)
    try {
      await api.del(`/api/exchanges/${existing.id}?v=${existing.version}`)
      await refresh()
      onClose()
    } catch (e) {
      setConfirmDelete(false)
      const err = e instanceof ApiError ? e : null
      setError({ message: err?.message ?? '削除に失敗しました', conflict: err?.code === 'CONFLICT' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title={existing ? '両替を編集' : '両替を追加'}>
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
          <Label>所有者</Label>
          <Segmented value={f.ownerId} options={state.members.map((m) => ({ value: m.id, label: m.name }))} onChange={(ownerId) => set({ ownerId })} />
        </div>
        <div>
          <Label>取得先</Label>
          <WalletPicker includeCash value={f.walletId || null} onChange={(id) => set({ walletId: id ?? '' })} />
          <p className="mt-1.5 text-xs text-slate-500">
            ウォレットの外貨をATMで現金化した場合は、新しい両替として登録しないでください（二重計上になります）。その現金で払った支出は、支払い方法を「ウォレット」にして記録します。
          </p>
        </div>
        <div>
          <Label htmlFor="xjpy">支払った日本円（手数料込み）</Label>
          <Input id="xjpy" inputMode="numeric" placeholder="例: 30000" value={f.jpy} onChange={(e) => set({ jpy: e.target.value })} />
        </div>
        <div>
          <Label htmlFor="xforeign">受け取った外貨（{f.currency}）</Label>
          <Input id="xforeign" inputMode="decimal" placeholder="例: 165.00" value={f.foreign} onChange={(e) => set({ foreign: e.target.value })} />
        </div>
        <div className={cn('rounded-xl p-3 text-center', rate ? 'bg-brand-50 text-brand-700' : 'bg-slate-100 text-slate-400')}>
          <p className="text-xs font-semibold">実質両替レート</p>
          <p className="text-2xl font-extrabold tabular-nums">{rate ? `¥${rate} / ${f.currency}` : '—'}</p>
        </div>
        <div>
          <Label htmlFor="xdate">両替日</Label>
          <Input id="xdate" type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} />
        </div>
        <div>
          <Label htmlFor="xmemo">メモ（任意）</Label>
          <Input id="xmemo" maxLength={200} placeholder="例: ウィーン空港ATM" value={f.memo} onChange={(e) => set({ memo: e.target.value })} />
        </div>
        {error && (
          <div>
            <ErrorBox message={error.message} />
            {error.conflict && (
              <Button variant="outline" className="mt-2 w-full" onClick={() => void refresh().then(onClose)}>
                最新の内容を読み込んで閉じる
              </Button>
            )}
          </div>
        )}
        <div className="grid gap-2 pb-2">
          <Button size="lg" disabled={saving} onClick={() => void save()}>
            {saving ? '保存中…' : existing ? '更新する' : '登録する'}
          </Button>
          {existing && (
            <Button variant="outline" className="text-rose-600" disabled={saving} onClick={() => setConfirmDelete(true)}>
              削除する
            </Button>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="この両替履歴を削除しますか？"
        message="削除すると、該当する現金・ウォレット払いの円換算額も再計算されます。"
        confirmLabel="削除する"
        busy={saving}
        onConfirm={() => void remove()}
      />
    </Sheet>
  )
}
