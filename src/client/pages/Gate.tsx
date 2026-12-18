import { useState } from 'react'
import { Avatar, ErrorBox } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input, Label } from '@/components/ui/input'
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
      setError(e instanceof ApiError ? e.message : 'ログインに失敗しました。もう一度試してください')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-8 bg-paper p-6">
      <div>
        <img src="/logo.png?v=2" alt="" width={72} height={72} className="mb-4 aspect-square h-[72px] w-[72px]" />
        <h1 className="text-4xl font-bold">旅わり</h1>
        <p className="mt-1 text-[15px] text-muted">ふたり旅の支出と精算</p>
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
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 bg-paper p-6">
      <div>
        <p className="text-[13px] text-muted">{state.trip.name}</p>
        <h1 className="mt-1 text-2xl font-bold">どちらですか？</h1>
      </div>
      <div className="grid gap-3">
        {members.map((m, i) => (
          <Button
            key={m.id}
            size="lg"
            variant="outline"
            className="h-20 justify-start gap-4 px-5 text-xl"
            onClick={() => setViewer(m.id)}
          >
            <Avatar name={m.name} index={i} className="h-11 w-11 text-lg" />
            <span className="min-w-0 truncate">{m.name}</span>
          </Button>
        ))}
      </div>
      <p className="text-[13px] text-muted">この端末に記憶されます。設定からいつでも切り替えられます。</p>
    </main>
  )
}
