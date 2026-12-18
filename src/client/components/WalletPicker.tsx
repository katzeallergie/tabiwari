import { Plus } from 'lucide-react'
import { useState } from 'react'
import type { Wallet } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, ApiError } from '@/lib/api'
import { useLoaded } from '@/lib/store'
import { cn } from '@/lib/utils'

const CASH = '__cash__'

/**
 * 外貨の取得先／支払い元の選択。ウォレット名は任意（Revolut・Wise など）で、その場で追加できる。
 * includeCash: true なら先頭に「現金」を出す（両替の取得先用。value は null = 現金）。
 */
export function WalletPicker({
  value,
  onChange,
  includeCash,
}: {
  value: string | null
  onChange: (walletId: string | null) => void
  includeCash: boolean
}) {
  const { state, refresh } = useLoaded()
  const wallets: Wallet[] = [...state.wallets].sort((a, b) => a.sortOrder - b.sortOrder)
  const [adding, setAdding] = useState(wallets.length === 0 && !includeCash)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const options = [
    ...(includeCash ? [{ id: CASH, label: '現金' }] : []),
    ...wallets.map((w) => ({ id: w.id, label: w.name })),
  ]
  const current = value ?? (includeCash ? CASH : null)

  async function add() {
    const n = name.trim()
    if (!n || busy) return
    setBusy(true)
    setError(null)
    try {
      const w = await api.post<Wallet>('/api/wallets', { id: crypto.randomUUID(), name: n })
      await refresh()
      onChange(w.id)
      setName('')
      setAdding(false)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '追加に失敗しました')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2">
      {options.length > 0 && (
        <div className="grid grid-cols-2 gap-2" role="radiogroup">
          {options.map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={current === o.id}
              onClick={() => onChange(o.id === CASH ? null : o.id)}
              className={cn(
                'min-h-12 min-w-0 break-words rounded-xl border px-2 text-base font-semibold transition active:scale-[0.98]',
                current === o.id ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-700',
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
      {adding ? (
        <div className="flex gap-2">
          <Input
            aria-label="新しいウォレット名"
            placeholder="ウォレット名（例: Revolut、Wise）"
            maxLength={30}
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void add()
              }
            }}
          />
          <Button type="button" variant="secondary" disabled={busy || !name.trim()} onClick={() => void add()}>
            追加
          </Button>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="flex items-center gap-1 text-sm font-bold text-brand-700">
          <Plus className="h-4 w-4" />
          ウォレットを追加
        </button>
      )}
      {error && <p className="text-sm text-rose-600">{error}</p>}
    </div>
  )
}
