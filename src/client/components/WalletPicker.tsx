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
        <div className="grid grid-cols-2 gap-1 rounded-[10px] bg-subtle p-1" role="radiogroup">
          {options.map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={current === o.id}
              onClick={() => onChange(o.id === CASH ? null : o.id)}
              className={cn(
                'min-h-11 min-w-0 break-words rounded-[8px] border-b-2 px-1.5 text-[15px] font-semibold transition [word-break:keep-all]',
                current === o.id ? 'border-rail bg-surface text-ink shadow-sm' : 'border-transparent text-muted active:bg-line/50',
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
            placeholder="ウォレット名（例: Revolut）"
            maxLength={30}
            value={name}
            autoFocus
            className="min-w-0 flex-1"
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
        <button type="button" onClick={() => setAdding(true)} className="flex min-h-11 items-center gap-1 whitespace-nowrap text-sm font-bold text-rail">
          <Plus className="h-4 w-4" />
          ウォレットを追加
        </button>
      )}
      {error && <p className="text-sm text-pay">{error}</p>}
    </div>
  )
}
