import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input, Label } from '@/components/ui/input'
import { ErrorBox } from '@/components/common'
import { api, ApiError } from '@/lib/api'
import { useStore } from '@/lib/store'

export function LoginPage() {
  const { onLoggedIn } = useStore()
  const [passcode, setPasscode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    if (busy || !passcode) return
    setBusy(true)
    setError(null)
    try {
      await api.post('/api/login', { passcode })
      onLoggedIn()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'ログインに失敗しました')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      <div className="text-center">
        <img src="/icon.svg" alt="" className="mx-auto h-20 w-20 rounded-2xl shadow" />
        <h1 className="mt-4 text-2xl font-extrabold">旅わり</h1>
        <p className="mt-1 text-sm text-slate-500">旅行の支出と精算</p>
      </div>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div>
          <Label htmlFor="pass">パスコード</Label>
          <Input
            id="pass"
            type="password"
            autoComplete="current-password"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            autoFocus
          />
        </div>
        {error && <ErrorBox message={error} />}
        <Button size="lg" className="w-full" type="submit" disabled={busy || !passcode}>
          {busy ? '確認中…' : '開く'}
        </Button>
      </form>
    </main>
  )
}

export function ViewerPicker() {
  const { state, setViewer } = useStore()
  if (!state) return null
  const members = [...state.members].sort((a, b) => a.sortOrder - b.sortOrder)
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      <div className="text-center">
        <h1 className="text-2xl font-extrabold">{state.trip.name}</h1>
        <p className="mt-2 text-slate-600">あなたはどちらですか？</p>
      </div>
      <div className="grid gap-3">
        {members.map((m) => (
          <Button key={m.id} size="lg" variant="outline" className="h-20 text-xl" onClick={() => setViewer(m.id)}>
            {m.name}
          </Button>
        ))}
      </div>
      <p className="text-center text-xs text-slate-500">この端末に記憶されます。設定画面でいつでも切り替えられます。</p>
    </main>
  )
}
