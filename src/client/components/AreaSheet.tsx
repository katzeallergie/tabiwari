import { useMemo, useState } from 'react'
import type { Area } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Sheet } from '@/components/ui/dialog'
import { Input, Label } from '@/components/ui/input'
import { useLoaded } from '@/lib/store'
import { cn } from '@/lib/utils'
import { errorText } from './CategorySheet'

const NEW_COUNTRY = '__new__'

export function AreaCreateSheet({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: (a: Area) => void
}) {
  const { state, classification } = useLoaded()
  const countries = useMemo(
    () => state.areas.filter((a) => a.kind === 'country' && !a.archivedAt).sort((a, b) => a.sortOrder - b.sortOrder),
    [state.areas],
  )
  const [countryId, setCountryId] = useState<string>(NEW_COUNTRY)
  const [city, setCity] = useState('')
  const [countryName, setCountryName] = useState('')
  const [flag, setFlag] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 開くたびに入力を空に戻す（描画中の state 調整）
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setCountryId(countries[0]?.id ?? NEW_COUNTRY)
      setCity('')
      setCountryName('')
      setFlag('')
      setError(null)
      setBusy(false)
    }
  }

  const isNew = countryId === NEW_COUNTRY
  const ready = city.trim() !== '' && (!isNew || (countryName.trim() !== '' && flag.trim() !== ''))

  async function submit() {
    if (!ready) {
      setError(isNew ? '国名・国旗・都市名を入力してください' : '都市名を入力してください')
      return
    }
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      let parent = countryId
      if (isNew) {
        const c = await classification.createArea({ kind: 'country', name: countryName.trim(), flag: flag.trim() })
        parent = c.id
        setCountryId(c.id)
      }
      const a = await classification.createArea({ kind: 'city', parentId: parent, name: city.trim() })
      onCreated(a)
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
      title="都市を追加"
      footer={
        <Button size="lg" className="w-full" disabled={busy || !ready} onClick={() => void submit()}>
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
        <div>
          <Label>国</Label>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="国">
            {[...countries.map((c) => ({ id: c.id, label: `${c.flag ?? ''} ${c.name}`.trim() })), { id: NEW_COUNTRY, label: '＋ 新しい国' }].map((o) => (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={countryId === o.id}
                onClick={() => setCountryId(o.id)}
                className={cn(
                  'min-h-11 whitespace-nowrap rounded-full border px-3.5 text-[15px] font-semibold',
                  countryId === o.id ? 'border-rail bg-rail text-white' : 'border-line bg-surface text-ink active:bg-subtle',
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
        {isNew && (
          <div className="flex gap-2">
            <div className="w-20 shrink-0">
              <Label htmlFor="area-flag">国旗</Label>
              <Input id="area-flag" value={flag} maxLength={8} placeholder="国旗" className="text-center text-xl" onChange={(e) => setFlag(e.target.value)} />
            </div>
            <div className="min-w-0 flex-1">
              <Label htmlFor="area-country">国名</Label>
              <Input id="area-country" value={countryName} maxLength={20} placeholder="例: イタリア" onChange={(e) => setCountryName(e.target.value)} />
            </div>
          </div>
        )}
        <div>
          <Label htmlFor="area-city">都市名</Label>
          <Input id="area-city" value={city} maxLength={20} placeholder="例: ローマ" autoFocus onChange={(e) => setCity(e.target.value)} />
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
