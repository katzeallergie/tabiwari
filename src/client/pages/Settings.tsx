import { useState } from 'react'
import { parseRateMicro, rateMicroToInput, type ForeignCurrency } from '@shared/money'
import { ErrorBox, PageHeader, Segmented } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input, Label } from '@/components/ui/input'
import { api, ApiError } from '@/lib/api'
import { downloadCsv, exchangesCsv, expensesCsv } from '@/lib/csv'
import { useLoaded } from '@/lib/store'
import { localDateString } from '@/lib/utils'

function SaveRow({ label, initial, placeholder, inputMode, onSave, onClear }: {
  label: string
  initial: string
  placeholder?: string
  inputMode?: 'text' | 'decimal'
  onSave: (v: string) => Promise<void>
  onClear?: () => Promise<void>
}) {
  const [v, setV] = useState(initial)
  const [state, setState] = useState<'idle' | 'busy' | 'saved' | string>('idle')
  async function run(fn: () => Promise<void>) {
    setState('busy')
    try {
      await fn()
      setState('saved')
      setTimeout(() => setState('idle'), 1500)
    } catch (e) {
      setState(e instanceof ApiError ? e.message : '保存に失敗しました')
    }
  }
  return (
    <div>
      <Label>{label}</Label>
      <div className="flex gap-2">
        <Input value={v} inputMode={inputMode} placeholder={placeholder} onChange={(e) => setV(e.target.value)} />
        <Button variant="secondary" disabled={state === 'busy'} onClick={() => void run(() => onSave(v))}>
          {state === 'saved' ? '保存済' : '保存'}
        </Button>
      </div>
      {onClear && initial !== '' && (
        <button type="button" className="mt-1 text-sm font-semibold text-rose-600" onClick={() => void run(async () => { await onClear(); setV('') })}>
          設定を解除
        </button>
      )}
      {state !== 'idle' && state !== 'busy' && state !== 'saved' && <p className="mt-1 text-sm text-rose-600">{state}</p>}
    </div>
  )
}

export function SettingsPage() {
  const { state, summary, viewerId, setViewer, refresh, logout, loadError } = useLoaded()
  const members = [...state.members].sort((a, b) => a.sortOrder - b.sortOrder)
  const rateOf = (c: ForeignCurrency) => state.rates.find((r) => r.currency === c)?.rateMicro

  return (
    <>
      <PageHeader title="設定" />
      <main className="mx-auto max-w-md space-y-4 p-4 pb-28">
        {loadError && <ErrorBox message={loadError} onRetry={() => void refresh()} />}

        <Card className="space-y-3">
          <h2 className="font-bold">あなたは誰？（表示の切り替え）</h2>
          <Segmented value={viewerId} options={members.map((m) => ({ value: m.id, label: m.name }))} onChange={setViewer} />
          <p className="text-xs text-slate-500">この端末での表示の視点だけを切り替えます。どちらを選んでもすべてのデータを操作できます。</p>
        </Card>

        <Card className="space-y-4">
          <h2 className="font-bold">旅行・メンバー</h2>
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
              label={`メンバー${i + 1}の名前`}
              initial={m.name}
              onSave={async (name) => {
                await api.put(`/api/members/${m.id}`, { name })
                await refresh()
              }}
            />
          ))}
        </Card>

        <Card className="space-y-4">
          <div>
            <h2 className="font-bold">カードの暫定為替レート</h2>
            <p className="mt-1 text-xs text-slate-500">
              カード請求額が確定するまでの目安です（円 / 外貨1単位）。現金の両替レートとは別です。未設定なら「換算待ち」になります。
            </p>
          </div>
          {(['EUR', 'CZK'] as const).map((c) => (
            <SaveRow
              key={`${c}-${rateOf(c) ?? ''}`}
              label={`${c}（円）`}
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
        </Card>

        <Card className="space-y-3">
          <h2 className="font-bold">CSVエクスポート</h2>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => downloadCsv(`tabiwari-expenses-${localDateString()}.csv`, expensesCsv(state, summary))}>
              支出
            </Button>
            <Button variant="outline" onClick={() => downloadCsv(`tabiwari-exchanges-${localDateString()}.csv`, exchangesCsv(state))}>
              両替
            </Button>
          </div>
        </Card>

        <Button variant="outline" className="w-full text-rose-600" onClick={() => void logout()}>
          ログアウト
        </Button>
      </main>
    </>
  )
}
