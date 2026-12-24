import { BellRing, CheckCircle2, Share, SquarePlus } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { DEFAULT_PUSH_PREFS, type PushPrefs } from '@shared/push'
import { Segmented } from '@/components/common'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { loadPushConfig, useDeviceOwner } from '@/lib/notifStore'
import { device, mergePrefs, type PushStatus } from '@/lib/push'
import { currentStatus, pushApi, reconcile, savePrefsDebounced, subscribeThisDevice, unsubscribeThisDevice } from '@/lib/pushClient'
import { useLoaded } from '@/lib/store'

const TOGGLES: { key: keyof PushPrefs; label: string; hint?: string }[] = [
  { key: 'notifyAdded', label: '支出の追加' },
  { key: 'notifyChanged', label: '支出の変更・削除', hint: '金額・通貨・支払者・負担割合の変更' },
  { key: 'notifySettled', label: '精算の完了', hint: '未確定がすべて確定したとき' },
  { key: 'notifySelf', label: '自分の操作も通知', hint: 'オフなら、相手の操作だけ届きます' },
  { key: 'showAmount', label: '金額を通知に表示', hint: 'ロック画面に金額が出ます' },
  { key: 'showReaction', label: 'コットのひとことを表示' },
]

function ToggleRow({ id, label, hint, on, onChange }: { id: string; label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-3 px-4 py-2">
      <div className="min-w-0">
        <p id={id} className="font-semibold">
          {label}
        </p>
        {hint && <p className="text-[13px] text-muted">{hint}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={id}
        onClick={() => onChange(!on)}
        className="-mr-2 flex h-11 shrink-0 items-center gap-2 rounded-full px-2"
      >
        <span className="w-7 text-right text-[13px] font-semibold text-muted">{on ? 'オン' : 'オフ'}</span>
        <span className="kot-switch" aria-hidden />
      </button>
    </div>
  )
}

function Step({ n, icon, children }: { n: number; icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-rail font-num text-[15px] font-bold text-white" aria-hidden>
        {n}
      </span>
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[12px] border border-line bg-paper text-rail" aria-hidden>
        {icon}
      </span>
      <p className="min-w-0 flex-1 text-[15px] leading-snug">{children}</p>
    </li>
  )
}

/** iPhone でホーム画面に追加する手順（共有ボタン → ホーム画面に追加 → ホーム画面のアイコンから開く） */
function InstallGuide() {
  return (
    <div className="space-y-3 px-4 py-4" data-testid="install-guide">
      <p className="font-semibold">通知を受け取るには、ホーム画面への追加が必要です</p>
      <p className="text-[13px] text-muted">iPhone では、ホーム画面に追加したアプリからだけ通知を受け取れます。Safari で開いて、次の 3 ステップで追加してください。</p>
      <ol className="space-y-3">
        <Step n={1} icon={<Share className="h-6 w-6" strokeWidth={1.75} />}>
          Safari の下にある<b>共有ボタン</b>をタップ
        </Step>
        <Step n={2} icon={<SquarePlus className="h-6 w-6" strokeWidth={1.75} />}>
          <b>「ホーム画面に追加」</b>を選んで、右上の「追加」
        </Step>
        <Step n={3} icon={<img src="/icon-192.png" alt="" width={32} height={32} className="h-8 w-8 rounded-[8px]" />}>
          ホーム画面の<b>旅わりのアイコン</b>から開き直して、この設定へ
        </Step>
      </ol>
    </div>
  )
}

function Note({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="space-y-1 px-4 py-4">
      <p className="font-semibold">{title}</p>
      {children && <div className="text-[13px] leading-relaxed text-muted">{children}</div>}
    </div>
  )
}

/** 設定画面の「通知」セクションの中身（外側の枠は Settings の Section が作る） */
export function PushSettingsBody() {
  const { state } = useLoaded()
  const members = useMemo(() => [...state.members].sort((a, b) => a.sortOrder - b.sortOrder), [state.members])
  const owner = useDeviceOwner()
  const [status, setStatus] = useState<PushStatus | null>(null)
  const [publicKey, setPublicKey] = useState('')
  const [prefs, setPrefs] = useState<PushPrefs>(DEFAULT_PUSH_PREFS)
  const [busy, setBusy] = useState<null | 'subscribe' | 'unsubscribe' | 'test'>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const refreshStatus = useCallback(async () => {
    let configured: boolean | null = null
    try {
      const c = await loadPushConfig()
      configured = c.configured
      setPublicKey(c.publicKey)
    } catch {
      /* 取れなければ未確認のまま（購読時にエラーが出る） */
    }
    setStatus(await currentStatus(configured))
  }, [])

  // 設定画面を開いたとき、所有者・購読をサーバーとそろえてから設定を読む
  useEffect(() => {
    let alive = true
    void (async () => {
      let key = ''
      try {
        key = (await loadPushConfig()).publicKey
      } catch {
        /* 後で状態表示に出る */
      }
      await reconcile(key || null)
      try {
        const d = await pushApi.getDevice()
        if (alive) setPrefs(mergePrefs(DEFAULT_PUSH_PREFS, d.prefs))
      } catch {
        /* 未登録（404）なら既定値のまま */
      }
      if (alive) await refreshStatus()
    })()
    return () => {
      alive = false
    }
  }, [refreshStatus])

  function setPref(key: keyof PushPrefs, v: boolean) {
    setPrefs((p) => mergePrefs(p, { [key]: v }))
    savePrefsDebounced({ [key]: v }, (e) => {
      setMessage({ kind: 'error', text: e instanceof ApiError ? e.message : '設定を保存できませんでした。もう一度試してください' })
    })
  }

  async function chooseOwner(id: string) {
    device.setOwner(id)
    setMessage(null)
    try {
      const d = await pushApi.putDevice(id)
      setPrefs(mergePrefs(DEFAULT_PUSH_PREFS, d.prefs))
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof ApiError ? e.message : '持ち主を保存できませんでした。もう一度試してください' })
    }
  }

  async function enable() {
    if (!owner || busy) return
    setBusy('subscribe')
    setMessage(null)
    try {
      await pushApi.putDevice(owner)
      const r = await subscribeThisDevice(publicKey)
      if (!r.ok && r.reason === 'failed') setMessage({ kind: 'error', text: r.message ?? '通知をオンにできませんでした。通信を確かめて、もう一度試してください' })
      if (!r.ok && r.reason === 'dismissed') setMessage({ kind: 'error', text: '許可されませんでした。オンにするには、もう一度ボタンを押して「許可」を選んでください' })
      await refreshStatus()
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof ApiError ? e.message : '通知をオンにできませんでした。もう一度試してください' })
    } finally {
      setBusy(null)
    }
  }

  async function disable() {
    if (busy) return
    setBusy('unsubscribe')
    setMessage(null)
    try {
      await unsubscribeThisDevice()
      setMessage({ kind: 'ok', text: 'この端末の通知をオフにしました' })
    } finally {
      await refreshStatus()
      setBusy(null)
    }
  }

  async function sendTest() {
    if (busy) return
    setBusy('test')
    setMessage(null)
    try {
      const r = await pushApi.test()
      setMessage(
        r.ok
          ? { kind: 'ok', text: 'テスト通知を送りました。数秒で届きます' }
          : { kind: 'error', text: 'テスト通知を送れませんでした。いったんオフにして、もう一度オンにしてみてください' },
      )
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof ApiError ? e.message : 'テスト通知を送れませんでした' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <div className="space-y-2 p-3">
        <p className="px-1 text-[13px] font-semibold text-muted">この端末の持ち主</p>
        <Segmented value={owner ?? ''} options={members.map((m) => ({ value: m.id, label: m.name }))} onChange={(id) => void chooseOwner(id)} />
        <p className="px-1 text-[13px] text-muted">支出を登録した人の判定と、通知の宛先に使います。「表示する人」を切り替えても変わりません。</p>
      </div>

      {status === null && <p className="px-4 py-4 text-[13px] text-muted">状態を確認しています…</p>}
      {status === 'needs-install' && <InstallGuide />}
      {status === 'unsupported' && (
        <Note title="このブラウザは通知に対応していません">
          対応しているブラウザ（iPhone は iOS 16.4 以降の Safari でホーム画面に追加したアプリ、Android は Chrome など）でお試しください。
        </Note>
      )}
      {status === 'server-off' && <Note title="サーバーで通知がまだ設定されていません">通知の送信設定が完了すると、ここからオンにできるようになります。</Note>}
      {status === 'denied' && (
        <Note title="通知が許可されていません">
          端末の設定から許可すると使えます。iPhone は「設定」アプリ → 「通知」 → 「旅わり」 → 「通知を許可」。ブラウザの場合は、サイトの設定で通知を「許可」にしてください。変更したあと、この画面を開き直してください。
        </Note>
      )}

      {(status === 'default' || status === 'unsubscribed') && (
        <div className="space-y-2 p-3">
          <Button size="lg" className="w-full" disabled={!owner || busy !== null} onClick={() => void enable()}>
            <BellRing className="h-5 w-5" aria-hidden />
            {busy === 'subscribe' ? 'オンにしています…' : 'この端末で通知をオンにする'}
          </Button>
          {!owner && <p className="px-1 text-[13px] text-muted">先に「この端末の持ち主」を選んでください。</p>}
          {owner && status === 'default' && <p className="px-1 text-[13px] text-muted">ボタンを押すと、通知の許可を確認する画面が出ます。</p>}
          {owner && status === 'unsubscribed' && <p className="px-1 text-[13px] text-muted">通知はオフです。</p>}
        </div>
      )}

      {status === 'subscribed' && (
        <>
          <div className="flex min-h-14 items-center gap-2 px-4 py-2" role="status">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-receive" aria-hidden />
            <p className="font-semibold text-receive">この端末の通知はオンです</p>
          </div>
          {TOGGLES.map((t) => (
            <ToggleRow key={t.key} id={`push-${t.key}`} label={t.label} hint={t.hint} on={prefs[t.key]} onChange={(v) => setPref(t.key, v)} />
          ))}
          <div className="grid grid-cols-2 gap-2 p-3">
            <Button variant="outline" disabled={busy !== null} onClick={() => void sendTest()}>
              {busy === 'test' ? '送信中…' : 'テスト通知'}
            </Button>
            <Button variant="outline" disabled={busy !== null} onClick={() => void disable()} className="text-pay">
              {busy === 'unsubscribe' ? '解除中…' : '通知をオフにする'}
            </Button>
          </div>
        </>
      )}

      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} className={message.kind === 'error' ? 'px-4 py-3 text-[13px] text-pay' : 'px-4 py-3 text-[13px] text-receive'}>
          {message.text}
        </p>
      )}
    </>
  )
}
