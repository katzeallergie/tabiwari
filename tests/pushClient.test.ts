import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_PUSH_PREFS } from '../src/shared/push'
import { debounce, derivePushStatus, isIosLike, mergePrefs, recipientOf, urlBase64ToUint8Array, urlToHashRoute, type PushEnvInfo } from '../src/client/lib/push'

const env = (o: Partial<PushEnvInfo> = {}): PushEnvInfo => ({
  hasApis: true,
  ios: false,
  standalone: false,
  permission: 'default',
  configured: true,
  hasSubscription: false,
  ...o,
})

describe('urlBase64ToUint8Array', () => {
  it('URL-safe base64 とパディング無しを変換する', () => {
    expect(Array.from(urlBase64ToUint8Array('AQID'))).toEqual([1, 2, 3])
    expect(Array.from(urlBase64ToUint8Array('-_8'))).toEqual([251, 255])
    expect(Array.from(urlBase64ToUint8Array('AQI'))).toEqual([1, 2])
  })
  it('VAPID 公開鍵（65 バイト）の長さになる', () => {
    const b64 = Buffer.from(new Uint8Array(65).fill(4)).toString('base64url')
    expect(urlBase64ToUint8Array(b64).length).toBe(65)
  })
})

describe('derivePushStatus', () => {
  it('iPhone でホーム画面に追加していなければ案内を最優先', () => {
    expect(derivePushStatus(env({ ios: true, standalone: false, hasApis: false }))).toBe('needs-install')
  })
  it('API が無ければ未対応', () => {
    expect(derivePushStatus(env({ hasApis: false }))).toBe('unsupported')
    expect(derivePushStatus(env({ ios: true, standalone: true, hasApis: false }))).toBe('unsupported')
  })
  it('サーバー未設定', () => {
    expect(derivePushStatus(env({ configured: false }))).toBe('server-off')
  })
  it('許可の状態と購読', () => {
    expect(derivePushStatus(env({ permission: 'denied' }))).toBe('denied')
    expect(derivePushStatus(env())).toBe('default')
    expect(derivePushStatus(env({ permission: 'granted' }))).toBe('unsubscribed')
    expect(derivePushStatus(env({ permission: 'granted', hasSubscription: true }))).toBe('subscribed')
  })
  it('サーバー設定が未取得でも許可状態は判定する', () => {
    expect(derivePushStatus(env({ configured: null, permission: 'denied' }))).toBe('denied')
  })
})

describe('isIosLike', () => {
  it('iPhone / iPadOS を判定する', () => {
    expect(isIosLike('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)', 'iPhone', 5)).toBe(true)
    expect(isIosLike('Mozilla/5.0 (Macintosh)', 'MacIntel', 5)).toBe(true)
    expect(isIosLike('Mozilla/5.0 (Macintosh)', 'MacIntel', 0)).toBe(false)
    expect(isIosLike('Mozilla/5.0 (Linux; Android 14)', 'Linux armv8l', 5)).toBe(false)
  })
})

describe('mergePrefs', () => {
  it('部分更新だけ重ね、未知のキー・型違いは無視する', () => {
    const p = mergePrefs(DEFAULT_PUSH_PREFS, { notifySelf: true, showAmount: false })
    expect(p).toEqual({ ...DEFAULT_PUSH_PREFS, notifySelf: true, showAmount: false })
    const q = mergePrefs(p, { notifyAdded: 'x', foo: true } as never)
    expect(q).toEqual(p)
    expect(DEFAULT_PUSH_PREFS.notifySelf).toBe(false)
  })
})

describe('debounce', () => {
  it('連続呼び出しを最後の 1 回にまとめ、cancel できる', () => {
    vi.useFakeTimers()
    const f = vi.fn()
    const d = debounce(f, 100)
    d(1)
    d(2)
    d(3)
    vi.advanceTimersByTime(99)
    expect(f).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(f).toHaveBeenCalledTimes(1)
    expect(f).toHaveBeenCalledWith(3)
    d(4)
    d.cancel()
    vi.advanceTimersByTime(500)
    expect(f).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})

describe('urlToHashRoute', () => {
  const o = 'https://tabiwari.kotcore.dev'
  it('通知の url を hash ルートにする', () => {
    expect(urlToHashRoute('/#/expense/abc', o)).toBe('/expense/abc')
    expect(urlToHashRoute('/#/', o)).toBe('/')
    expect(urlToHashRoute(`${o}/#/expense/abc`, o)).toBe('/expense/abc')
  })
  it('不正・別オリジン・hash 無しはホーム', () => {
    expect(urlToHashRoute(undefined, o)).toBe('/')
    expect(urlToHashRoute('https://evil.example/#/expense/x', o)).toBe('/')
    expect(urlToHashRoute('/', o)).toBe('/')
    expect(urlToHashRoute('/#expense', o)).toBe('/')
  })
})

describe('recipientOf', () => {
  it('所有者を優先し、なければ viewer', () => {
    expect(recipientOf('a', 'b', ['a', 'b'])).toBe('a')
    expect(recipientOf(null, 'b', ['a', 'b'])).toBe('b')
    expect(recipientOf('zzz', 'b', ['a', 'b'])).toBe('b')
    expect(recipientOf(null, null, ['a', 'b'])).toBeNull()
  })
})
