import { ChevronRight } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'wouter'
import { parseRateMicro, rateMicroToInput, type ForeignCurrency } from '@shared/money'
import { ErrorBox, PageHeader, Segmented } from '@/components/common'
import { FinaleSettingsRow } from '@/components/finale/FinaleEntryCard'
import { PushSettingsBody } from '@/components/PushSettings'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, ApiError } from '@/lib/api'
import { downloadCsv, exchangesCsv, expensesCsv } from '@/lib/csv'
import { useKotCollection } from '@/lib/kotCollection'
import { newEffectIds } from '@/lib/kotInfo'
import { discoveredCount, KOT_TOTAL } from '@/lib/kotTicket'
import { prefs } from '@/lib/prefs'
import { useLoaded } from '@/lib/store'
import { cn, localDateString } from '@/lib/utils'

function Section({ title, helper, children }: { title: string; helper?: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="px-1 text-[15px] font-bold">{title}</h2>
      {helper && <p className="mt-0.5 px-1 text-[13px] text-muted">{helper}</p>}
      <div className="mt-2 divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface">{children}</div>
    </section>
  )
}

function SaveRow({
  label,
  initial,
  placeholder,
  inputMode,
  onSave,
  onClear,
  clearLabel = 'クリア',
  danger,
}: {
  label: string
  initial: string
  placeholder?: string
  inputMode?: 'text' | 'decimal'
  onSave: (v: string) => Promise<void>
  onClear?: () => Promise<void>
  clearLabel?: string
  danger?: boolean
}) {
  const [v, setV] = useState(initial)
  const [state, setState] = useState<'idle' | 'busy' | 'saved' | { error: string }>('idle')
  const dirty = v.trim() !== initial.trim()
  async function run(fn: () => Promise<void>) {
    setState('busy')
    try {
      await fn()
      setState('saved')
      setTimeout(() => setState('idle'), 1800)
    } catch (e) {
      setState({ error: e instanceof ApiError ? e.message : '保存できませんでした。もう一度試してください' })
    }
  }
  const save = () => {
    if (dirty && state !== 'busy') void run(() => onSave(v))
  }
  return (
    <div className="px-4 py-2">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="min-w-0 truncate text-[13px] font-semibold text-muted">{label}</span>
        {state === 'saved' ? (
          <span className="animate-fade-in shrink-0 whitespace-nowrap text-[13px] font-semibold text-receive" role="status">
            保存しました
          </span>
        ) : (
          onClear &&
          initial !== '' && (
            <button
              type="button"
              className={cn(
                'flex h-11 shrink-0 items-center whitespace-nowrap px-2 text-[13px] font-semibold',
                danger ? 'text-pay' : 'text-muted',
              )}
              onClick={() =>
                void run(async () => {
                  await onClear()
                  setV('')
                })
              }
            >
              {clearLabel}
            </button>
          )
        )}
      </div>
      <div className="flex items-center gap-2 pb-1">
        <Input
          aria-label={label}
          value={v}
          inputMode={inputMode}
          placeholder={placeholder}
          enterKeyHint="done"
          className="min-w-0 flex-1"
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              save()
            }
          }}
        />
        {dirty && (
          <Button disabled={state === 'busy'} onClick={save}>
            {state === 'busy' ? '保存中' : '保存'}
          </Button>
        )}
      </div>
      {typeof state === 'object' && <p className="pb-1 text-[13px] text-pay">{state.error}</p>}
    </div>
  )
}

function AddWallet({ onAdded }: { onAdded: () => Promise<void> }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function add() {
    if (!name.trim() || busy) return
    setBusy(true)
    setError(null)
    try {
      await api.post('/api/wallets', { id: crypto.randomUUID(), name: name.trim() })
      setName('')
      await onAdded()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '追加できませんでした。もう一度試してください')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="px-4 py-2">
      <label htmlFor="new-wallet" className="flex min-h-11 items-center text-[13px] font-semibold text-muted">
        ウォレットを追加
      </label>
      <div className="flex items-center gap-2 pb-1">
        <Input
          id="new-wallet"
          value={name}
          maxLength={30}
          placeholder="例: Revolut、Wise"
          enterKeyHint="done"
          className="min-w-0 flex-1"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void add()
            }
          }}
        />
        <Button variant="secondary" disabled={busy || !name.trim()} onClick={() => void add()}>
          追加
        </Button>
      </div>
      {error && <p className="pb-1 text-[13px] text-pay">{error}</p>}
    </div>
  )
}

function KotSection() {
  const [on, setOn] = useState(() => prefs.getKotPlay())
  const { data, error } = useKotCollection()
  const count = data ? discoveredCount(data.found) : null
  return (
    <Section title="コット">
      <div className="flex min-h-14 items-center justify-between gap-3 px-4 py-2">
        <div className="min-w-0">
          <p id="kot-play-label" className="font-semibold">
            コットの演出
          </p>
          <p className="text-[13px] text-muted">この端末だけの設定です。</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby="kot-play-label"
          onClick={() => {
            prefs.setKotPlay(!on)
            setOn(!on)
          }}
          className="-mr-2 flex h-11 shrink-0 items-center gap-2 rounded-full px-2"
        >
          <span className="w-7 text-right text-[13px] font-semibold text-muted">{on ? 'オン' : 'オフ'}</span>
          <span className="kot-switch" aria-hidden />
        </button>
      </div>
      <Link href="/kot" className="flex min-h-14 items-center justify-between gap-3 px-4 py-2 active:bg-paper">
        <span className="flex items-center gap-2 font-semibold">
          コット図鑑
          {data && newEffectIds(data.found).length > 0 && (
            <span data-testid="kot-new-dot" className="rounded-full bg-pay px-1.5 py-0.5 text-[11px] font-extrabold leading-tight tracking-wide text-white">
              NEW
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-1 text-muted">
          <span className="font-num text-[17px] font-semibold tabular-nums text-ink">{count === null ? (error ? '–' : '…') : count}</span>
          <span className="font-num text-[17px] tabular-nums"> / {KOT_TOTAL}</span>
          <ChevronRight className="h-5 w-5" />
        </span>
      </Link>
      <p className="px-4 py-3 text-[13px] text-muted">
        支出を削除しても、出会ったコットは図鑑に残ります。演出のオン・オフは再生だけに関わり、図鑑には影響しません。
      </p>
    </Section>
  )
}

export function SettingsPage() {
  const { state, summary, viewerId, setViewer, refresh, logout, loadError } = useLoaded()
  const members = [...state.members].sort((a, b) => a.sortOrder - b.sortOrder)
  const rateOf = (c: ForeignCurrency) => state.rates.find((r) => r.currency === c)?.rateMicro

  return (
    <>
      <PageHeader title="設定" />
      <main className="mx-auto max-w-md space-y-6 px-4 pb-28 pt-1">
        {loadError && <ErrorBox message={loadError} onRetry={() => void refresh()} />}

        <Section title="表示する人" helper="この端末だけの設定です。">
          <div className="p-3">
            <Segmented value={viewerId} options={members.map((m) => ({ value: m.id, label: m.name }))} onChange={setViewer} />
          </div>
        </Section>

        <Section title="通知" helper="ふたりの支出の追加・変更をお知らせします。設定はこの端末だけです。">
          <PushSettingsBody />
        </Section>

        <KotSection />

        {state.trip.endDate && (
          <Section title="旅のおわり">
            <FinaleSettingsRow trip={state.trip} />
          </Section>
        )}

        <Section title="旅行とメンバー">
          <SaveRow
            label="旅行名"
            initial={state.trip.name}
            onSave={async (name) => {
              await api.put('/api/trip', { name })
              await refresh()
            }}
          />
          {members.map((m, i) => (
            <SaveRow
              key={m.id}
              label={`メンバー${i + 1}`}
              initial={m.name}
              onSave={async (name) => {
                await api.put(`/api/members/${m.id}`, { name })
                await refresh()
              }}
            />
          ))}
        </Section>

        <Section title="分類" helper="エリア・カテゴリ・タグを追加、並べ替え、アーカイブできます。">
          <Link href="/manage" className="flex min-h-14 items-center justify-between gap-3 px-4 py-2 active:bg-paper">
            <span className="font-semibold">分類の管理</span>
            <ChevronRight className="h-5 w-5 shrink-0 text-muted" />
          </Link>
          <Link href="/classify" className="flex min-h-14 items-center justify-between gap-3 px-4 py-2 active:bg-paper">
            <span className="font-semibold">支出をまとめて分類</span>
            <ChevronRight className="h-5 w-5 shrink-0 text-muted" />
          </Link>
        </Section>

        <Section title="カードの仮レート" helper="請求額が分かるまでの目安（1単位あたりの円）。">
          {(['EUR', 'CZK'] as const).map((c) => (
            <SaveRow
              key={`${c}-${rateOf(c) ?? ''}`}
              label={c}
              initial={rateOf(c) ? rateMicroToInput(rateOf(c)!) : ''}
              placeholder="例: 180.5"
              inputMode="decimal"
              onSave={async (v) => {
                const micro = parseRateMicro(v)
                if (micro === null) throw new ApiError(0, 'VALIDATION', 'レートは正の数（小数6桁まで）で入力してください')
                await api.put(`/api/rates/${c}`, { rateMicro: micro })
                await refresh()
              }}
              onClear={async () => {
                await api.put(`/api/rates/${c}`, { rateMicro: null })
                await refresh()
              }}
            />
          ))}
        </Section>

        <Section title="外貨ウォレット" helper="使用中のウォレットは削除できません。">
          {state.wallets.map((w) => (
            <SaveRow
              key={w.id}
              label="名前"
              initial={w.name}
              clearLabel="削除"
              danger
              onSave={async (name) => {
                await api.put(`/api/wallets/${w.id}`, { name })
                await refresh()
              }}
              onClear={async () => {
                await api.del(`/api/wallets/${w.id}`)
                await refresh()
              }}
            />
          ))}
          <AddWallet onAdded={refresh} />
        </Section>

        <Section title="CSV書き出し">
          <div className="grid grid-cols-2 gap-2 p-3">
            <Button variant="outline" onClick={() => downloadCsv(`tabiwari-expenses-${localDateString()}.csv`, expensesCsv(state, summary))}>
              支出
            </Button>
            <Button variant="outline" onClick={() => downloadCsv(`tabiwari-exchanges-${localDateString()}.csv`, exchangesCsv(state))}>
              両替
            </Button>
          </div>
        </Section>

        <button
          type="button"
          onClick={() => void logout()}
          className="flex h-12 w-full items-center justify-center rounded-[14px] border border-line bg-surface font-semibold text-pay active:bg-paper"
        >
          ログアウト
        </button>
      </main>
    </>
  )
}
