import { ChevronLeft, Trash2 } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { detectPreset, presetShares, type SharePreset } from '@shared/calc'
import { decimals, minorToInput, parseMinor, SYMBOL, type Currency } from '@shared/money'
import { expenseInputSchema } from '@shared/schemas'
import type { Expense, PayMethod } from '@shared/types'
import { ErrorBox, PageHeader, Segmented } from '@/components/common'
import { WalletPicker } from '@/components/WalletPicker'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/dialog'
import { Input, Label } from '@/components/ui/input'
import { api, ApiError } from '@/lib/api'
import { prefs, useDraft } from '@/lib/prefs'
import { useLoaded } from '@/lib/store'
import { localDateString } from '@/lib/utils'

interface Form {
  id: string
  amount: string
  currency: Currency
  payerId: string
  method: PayMethod
  walletId: string
  title: string
  preset: SharePreset
  date: string
  confirmed: string
}

export function ExpenseFormPage({ id }: { id?: string }) {
  const { state } = useLoaded()
  const existing = id ? state.expenses.find((e) => e.id === id) : undefined
  if (id && !existing) {
    return (
      <>
        <PageHeader title="支出" back={<BackLink />} />
        <main className="mx-auto max-w-md p-4">
          <ErrorBox message="この支出は見つかりません（削除された可能性があります）。" />
        </main>
      </>
    )
  }
  // 編集対象が変わったらフォームを作り直す
  return <ExpenseFormInner key={existing ? `${existing.id}` : 'new'} existing={existing} />
}

function BackLink() {
  return (
    <Link href="/" className="-ml-2 rounded-full p-2 text-slate-600 active:bg-slate-100" aria-label="戻る">
      <ChevronLeft className="h-6 w-6" />
    </Link>
  )
}

function defaultWalletId(wallets: { id: string }[]): string {
  const last = prefs.getWallet()
  return wallets.find((w) => w.id === last)?.id ?? wallets[0]?.id ?? ''
}

function initialFor(
  existing: Expense | undefined,
  viewerId: string,
  state: ReturnType<typeof useLoaded>['state'],
): Form {
  const members = state.members
  if (existing) {
    return {
      id: existing.id,
      amount: minorToInput(existing.amount, existing.currency),
      currency: existing.currency,
      payerId: existing.payerId,
      method: existing.method,
      walletId: existing.walletId ?? defaultWalletId(state.wallets),
      title: existing.title,
      preset: detectPreset(existing.shares, members) ?? '50:50',
      date: existing.date,
      confirmed: existing.confirmedJpy === null ? '' : String(existing.confirmedJpy),
    }
  }
  return {
    id: crypto.randomUUID(),
    amount: '',
    currency: prefs.getCurrency(),
    payerId: viewerId,
    method: prefs.getMethod(),
    walletId: defaultWalletId(state.wallets),
    title: '',
    preset: '50:50',
    date: localDateString(),
    confirmed: '',
  }
}

function ExpenseFormInner({ existing }: { existing?: Expense }) {
  const { state, viewerId, refresh, nameOf } = useLoaded()
  const [, navigate] = useLocation()
  const members = state.members
  // 編集開始時のバージョン（同時編集の検知用）。再読み込みするまで固定。
  const [baseVersion, setBaseVersion] = useState(existing?.version ?? 0)
  const [original, setOriginal] = useState(existing)

  const draft = useDraft<Form>('tabiwari.draft.expense', () => initialFor(existing, viewerId, state), !existing)
  const form = draft.value
  const set = (patch: Partial<Form>) => draft.setValue((f) => ({ ...f, ...patch }))

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<{ message: string; conflict?: boolean } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const amountRef = useRef<HTMLInputElement>(null)

  const amountMinor = parseMinor(form.amount, form.currency)
  const isWallet = form.method === 'wallet'
  // 確定日本円額: カードは請求額、ウォレットは決済時に自動両替された実際の円負担額
  const canConfirm = (form.method === 'card' || isWallet) && form.currency !== 'JPY'
  const confirmedJpy = form.confirmed.trim() === '' ? null : parseMinor(form.confirmed, 'JPY')

  // 金額・通貨・支払者・支払い方法を変えたのに古い確定額が残っている状態
  const keyChanged =
    !!original &&
    (amountMinor !== original.amount ||
      form.currency !== original.currency ||
      form.payerId !== original.payerId ||
      form.method !== original.method)
  const needsReconfirm =
    keyChanged && canConfirm && original!.confirmedJpy !== null && form.confirmed === String(original!.confirmedJpy)

  const presetOptions = useMemo(() => {
    const [a, b] = [...members].sort((x, y) => x.sortOrder - y.sortOrder)
    return [
      { value: '50:50' as const, label: '50 : 50' },
      { value: '60:40' as const, label: `${a.name} 60% / ${b.name} 40%` },
      { value: '40:60' as const, label: `${a.name} 40% / ${b.name} 60%` },
      { value: 'first-only' as const, label: `${a.name}のみ負担` },
      { value: 'second-only' as const, label: `${b.name}のみ負担` },
    ]
  }, [members])

  async function reloadLatest() {
    await refresh()
    const latest = existing && state.expenses.find((e) => e.id === existing.id)
    setError(null)
    if (latest) {
      setBaseVersion(latest.version)
      setOriginal(latest)
      draft.setValue(initialFor(latest, viewerId, state))
    }
  }

  async function save() {
    if (saving) return
    setError(null)
    if (amountMinor === null || amountMinor < 1) {
      setError({ message: '金額を正しく入力してください' })
      amountRef.current?.focus()
      return
    }
    if (canConfirm && form.confirmed.trim() !== '' && (confirmedJpy === null || confirmedJpy < 0)) {
      setError({ message: '確定日本円金額を正しく入力してください' })
      return
    }
    if (needsReconfirm) {
      setError({ message: '金額などを変更したため、確定日本円金額の再入力が必要です（空欄にすると請求額待ちに戻ります）' })
      return
    }
    if (isWallet && !form.walletId) {
      setError({ message: '外貨ウォレットを選択（または追加）してください' })
      return
    }
    const payload = {
      id: form.id,
      payerId: form.payerId,
      date: form.date,
      title: form.title.trim(),
      method: form.method,
      walletId: isWallet ? form.walletId : null,
      currency: form.currency,
      amount: amountMinor,
      confirmedJpy: canConfirm ? confirmedJpy : null,
      shares: presetShares(form.preset, members),
      ...(existing ? { expectedVersion: baseVersion } : {}),
    }
    const parsed = expenseInputSchema.safeParse(payload)
    if (!parsed.success) {
      setError({ message: parsed.error.issues[0]?.message ?? '入力内容を確認してください' })
      return
    }
    setSaving(true)
    try {
      if (existing) await api.put(`/api/expenses/${existing.id}`, parsed.data)
      else await api.post('/api/expenses', parsed.data)
      prefs.setCurrency(form.currency)
      prefs.setMethod(form.method)
      if (isWallet) prefs.setWallet(form.walletId)
      draft.clear()
      await refresh()
      navigate('/')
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
      await api.del(`/api/expenses/${existing.id}?v=${baseVersion}`)
      await refresh()
      navigate('/')
    } catch (e) {
      setConfirmDelete(false)
      const err = e instanceof ApiError ? e : null
      setError({ message: err?.message ?? '削除に失敗しました', conflict: err?.code === 'CONFLICT' })
    } finally {
      setSaving(false)
    }
  }

  const symbol = SYMBOL[form.currency]

  return (
    <>
      <PageHeader
        title={existing ? '支出を編集' : '支出を追加'}
        back={<BackLink />}
        right={
          existing && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="rounded-full p-2 text-rose-600 active:bg-rose-50"
              aria-label="削除"
            >
              <Trash2 className="h-5 w-5" />
            </button>
          )
        }
      />
      <main className="mx-auto max-w-md space-y-5 p-4 pb-40">
        {draft.restored && !existing && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">前回の入力途中の内容を復元しました。</p>
        )}

        <div>
          <Label htmlFor="amount">金額</Label>
          <div className="flex items-center gap-2 rounded-2xl border-2 border-slate-300 bg-white px-4 focus-within:border-brand-500">
            <span className="text-2xl font-bold text-slate-400">{symbol}</span>
            <input
              id="amount"
              ref={amountRef}
              inputMode={decimals(form.currency) === 0 ? 'numeric' : 'decimal'}
              autoComplete="off"
              enterKeyHint="done"
              placeholder="0"
              value={form.amount}
              onChange={(e) => set({ amount: e.target.value })}
              className="h-20 min-w-0 flex-1 bg-transparent text-right text-4xl font-bold tabular-nums outline-none"
              autoFocus={!existing}
            />
          </div>
          <div className="mt-3">
            <Segmented
              value={form.currency}
              options={[
                { value: 'JPY', label: 'JPY 円' },
                { value: 'EUR', label: 'EUR €' },
                { value: 'CZK', label: 'CZK Kč' },
              ]}
              onChange={(currency) => {
                // 小数桁が変わる通貨に切り替えたら、入力済みの金額を正しい形に直す
                const minor = parseMinor(form.amount, form.currency)
                const amount =
                  decimals(currency) === decimals(form.currency) || minor === null
                    ? form.amount
                    : currency === 'JPY'
                      ? String(Math.floor(minor / 100))
                      : minorToInput(minor * 100, currency)
                set({ currency, amount })
              }}
            />
          </div>
        </div>

        <div>
          <Label>支払い方法</Label>
          <Segmented
            value={form.method}
            options={[
              { value: 'card', label: 'カード' },
              { value: 'cash', label: '現金' },
              { value: 'wallet', label: 'ウォレット' },
            ]}
            onChange={(method) => set({ method, walletId: form.walletId || defaultWalletId(state.wallets) })}
          />
        </div>

        {isWallet && (
          <div>
            <Label>外貨ウォレット</Label>
            <WalletPicker includeCash={false} value={form.walletId || null} onChange={(id) => set({ walletId: id ?? '' })} />
          </div>
        )}

        <div>
          <Label>支払者</Label>
          <Segmented
            value={form.payerId}
            options={members.map((m) => ({ value: m.id, label: m.name }))}
            onChange={(payerId) => set({ payerId })}
          />
        </div>

        <div>
          <Label htmlFor="title">内容（空欄でもOK）</Label>
          <Input id="title" value={form.title} maxLength={100} placeholder="例: ランチ、タクシー" onChange={(e) => set({ title: e.target.value })} />
        </div>

        <div>
          <Label>負担割合</Label>
          <Segmented value={form.preset} options={presetOptions} cols={1} onChange={(preset) => set({ preset })} />
        </div>

        <div>
          <Label htmlFor="date">支払い日</Label>
          <Input id="date" type="date" value={form.date} onChange={(e) => set({ date: e.target.value })} />
        </div>

        {canConfirm && (
          <div>
            <Label htmlFor="confirmed">
              {isWallet ? '実際の円負担額（決済時に自動両替された場合）' : '確定日本円金額（カード請求額・分かれば）'}
            </Label>
            <Input
              id="confirmed"
              inputMode="numeric"
              placeholder={isWallet ? '未入力なら両替レートで換算' : '未入力なら「請求額待ち」'}
              value={form.confirmed}
              onChange={(e) => set({ confirmed: e.target.value })}
            />
            {needsReconfirm && (
              <div className="mt-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900" role="alert">
                金額・通貨・支払者・支払い方法を変更したため、確定額（¥{original!.confirmedJpy?.toLocaleString('ja-JP')}）は再入力が必要です。
                <button type="button" onClick={() => set({ confirmed: '' })} className="ml-2 font-bold underline">
                  空にして請求額待ちに戻す
                </button>
              </div>
            )}
          </div>
        )}
        {!canConfirm && existing?.confirmedJpy != null && (
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            この支払い方法・通貨では確定日本円金額は使われません。保存すると確定額（¥{existing.confirmedJpy.toLocaleString('ja-JP')}）は破棄されます。
          </p>
        )}
        {form.method === 'cash' && form.currency !== 'JPY' && (
          <p className="rounded-xl bg-sky-50 p-3 text-sm text-sky-900">
            {nameOf(form.payerId)}の現金の両替履歴（{form.currency}）の加重平均レートで円換算します。
          </p>
        )}
        {isWallet && form.currency !== 'JPY' && (
          <p className="rounded-xl bg-sky-50 p-3 text-sm text-sky-900">
            事前に両替した残高から払った場合は、{nameOf(form.payerId)}の「{state.wallets.find((w) => w.id === form.walletId)?.name ?? 'ウォレット'}」の両替履歴（{form.currency}）の加重平均レートで円換算します。
            決済時に自動両替された場合は、実際の円負担額を入力するとそちらを優先します。
          </p>
        )}

        {error && (
          <div>
            <ErrorBox message={error.message} />
            {error.conflict && (
              <Button variant="outline" className="mt-2 w-full" onClick={() => void reloadLatest()}>
                最新の内容を読み込む
              </Button>
            )}
          </div>
        )}
      </main>

      <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto max-w-md p-3">
          <Button size="lg" className="w-full" disabled={saving} onClick={() => void save()}>
            {saving ? '保存中…' : existing ? '更新する' : '登録する'}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="この支出を削除しますか？"
        message={`${existing?.title || '名称未入力'} を削除します。この操作は取り消せません。`}
        confirmLabel="削除する"
        busy={saving}
        onConfirm={() => void remove()}
      />
    </>
  )
}
