import { Check } from 'lucide-react'
import { useState } from 'react'
import { CATEGORY_PALETTE } from '@shared/classification'
import type { Category } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Sheet } from '@/components/ui/dialog'
import { Input, Label } from '@/components/ui/input'
import { ApiError } from '@/lib/api'
import { useLoaded } from '@/lib/store'
import { cn } from '@/lib/utils'

/** 色の選択。value=null は「おまかせ（自動）」 */
export function ColorSwatches({
  value,
  onChange,
  allowAuto = true,
}: {
  value: string | null
  onChange: (c: string | null) => void
  allowAuto?: boolean
}) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="色">
      {allowAuto && (
        <button
          type="button"
          role="radio"
          aria-checked={value === null}
          onClick={() => onChange(null)}
          className={cn(
            'flex h-11 min-w-11 items-center justify-center rounded-full border px-3 text-[13px] font-semibold',
            value === null ? 'border-rail bg-rail-soft text-rail' : 'border-line text-muted',
          )}
        >
          自動
        </button>
      )}
      {CATEGORY_PALETTE.map((c) => {
        const on = value?.toLowerCase() === c
        return (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={`色 ${c}`}
            onClick={() => onChange(c)}
            className={cn('flex h-11 w-11 items-center justify-center rounded-full border-2', on ? 'border-ink' : 'border-transparent')}
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full text-white" style={{ background: c }}>
              {on && <Check className="h-4 w-4" strokeWidth={3} />}
            </span>
          </button>
        )
      })}
    </div>
  )
}

export function errorText(e: unknown, fallback: string): string {
  if (e instanceof ApiError) return e.status === 409 ? '同じ名前がすでにあります（アーカイブ済みを含みます）' : e.message
  return fallback
}

export function CategoryCreateSheet({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: (c: Category) => void
}) {
  const { classification } = useLoaded()
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('')
  const [color, setColor] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 開くたびに入力を空に戻す（描画中の state 調整）
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setName('')
      setEmoji('')
      setColor(null)
      setError(null)
      setBusy(false)
    }
  }

  async function submit() {
    const n = name.trim()
    if (!n) {
      setError('名称を入力してください')
      return
    }
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const c = await classification.createCategory({ name: n, emoji: emoji.trim() || null, color })
      onCreated(c)
      onClose()
    } catch (e) {
      setError(errorText(e, '追加に失敗しました'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="カテゴリを追加"
      footer={
        <Button size="lg" className="w-full" disabled={busy || !name.trim()} onClick={() => void submit()}>
          {busy ? '追加中…' : '追加する'}
        </Button>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div className="flex gap-2">
          <div className="w-20 shrink-0">
            <Label htmlFor="cat-emoji">絵文字</Label>
            <Input id="cat-emoji" value={emoji} maxLength={4} placeholder="任意" className="text-center text-xl" onChange={(e) => setEmoji(e.target.value)} />
          </div>
          <div className="min-w-0 flex-1">
            <Label htmlFor="cat-name">名称</Label>
            <Input id="cat-name" value={name} maxLength={20} placeholder="例: 食費" autoFocus onChange={(e) => setName(e.target.value)} />
          </div>
        </div>
        <div>
          <Label>色（任意）</Label>
          <ColorSwatches value={color} onChange={setColor} />
        </div>
        {error && (
          <p className="text-sm text-pay" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Sheet>
  )
}
