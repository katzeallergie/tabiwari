/** Web Push のブラウザ API とサーバー API をつなぐ。許可ダイアログは subscribeThisDevice（ボタン押下）からだけ出る */
import type { NotificationList, PushConfig, PushDevice, PushPrefs } from '@shared/push'
import { api, ApiError } from './api'
import { debounce, derivePushStatus, device, isIosLike, urlBase64ToUint8Array, type PushEnvInfo, type PushStatus } from './push'

const WANT_KEY = 'tabiwari.pushWanted'

function wanted(): boolean {
  try {
    return localStorage.getItem(WANT_KEY) === '1'
  } catch {
    return false
  }
}
function setWanted(on: boolean) {
  try {
    if (on) localStorage.setItem(WANT_KEY, '1')
    else localStorage.removeItem(WANT_KEY)
  } catch {
    /* 無視 */
  }
}

export function hasPushApis(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

export function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean }
  return nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true
}

export function registerServiceWorker(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  navigator.serviceWorker.register('/sw.js').catch(() => {
    /* 登録できなくてもアプリは使える */
  })
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null
  try {
    await navigator.serviceWorker.register('/sw.js')
    return await navigator.serviceWorker.ready
  } catch {
    return null
  }
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!hasPushApis()) return null
  try {
    const reg = await registration()
    return (await reg?.pushManager.getSubscription()) ?? null
  } catch {
    return null
  }
}

export async function readEnv(configured: boolean | null): Promise<PushEnvInfo> {
  const sub = await currentSubscription()
  return {
    hasApis: hasPushApis(),
    ios: isIosLike(navigator.userAgent, navigator.platform, navigator.maxTouchPoints),
    standalone: isStandalone(),
    permission: 'Notification' in window ? Notification.permission : 'unsupported',
    configured,
    hasSubscription: sub !== null,
  }
}

export async function currentStatus(configured: boolean | null): Promise<PushStatus> {
  return derivePushStatus(await readEnv(configured))
}

export const pushApi = {
  config: () => api.get<PushConfig>('/api/push/config'),
  putDevice: (ownerMemberId: string, prefs?: Partial<PushPrefs>) =>
    api.put<PushDevice>('/api/push/device', { deviceId: device.id(), ownerMemberId, ...(prefs ? { prefs } : {}) }),
  getDevice: () => api.get<PushDevice>(`/api/push/device/${device.id()}`),
  test: () => api.post<{ ok: boolean }>('/api/push/test', { deviceId: device.id() }),
}

function toBody(sub: PushSubscription) {
  const j = sub.toJSON()
  return { endpoint: sub.endpoint, keys: { p256dh: j.keys?.p256dh ?? '', auth: j.keys?.auth ?? '' } }
}

async function sendSubscription(sub: PushSubscription): Promise<void> {
  await api.post('/api/push/subscribe', { deviceId: device.id(), subscription: toBody(sub) })
  device.setEndpoint(sub.endpoint)
}

/** ボタン押下で呼ぶ。許可を求め、購読してサーバーに登録する */
export async function subscribeThisDevice(publicKey: string): Promise<{ ok: true } | { ok: false; reason: 'denied' | 'failed' | 'dismissed'; message?: string }> {
  try {
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
    if (perm === 'denied') return { ok: false, reason: 'denied' }
    if (perm !== 'granted') return { ok: false, reason: 'dismissed' }
    const reg = await registration()
    if (!reg) return { ok: false, reason: 'failed', message: 'Service Worker を登録できませんでした' }
    let sub = await reg.pushManager.getSubscription()
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) })
    await sendSubscription(sub)
    setWanted(true)
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: 'failed', message: e instanceof ApiError ? e.message : undefined }
  }
}

/** 購読を解除する（ブラウザ側とサーバー側の両方） */
export async function unsubscribeThisDevice(): Promise<void> {
  setWanted(false)
  const sub = await currentSubscription()
  device.setEndpoint(null)
  if (!sub) return
  const endpoint = sub.endpoint
  try {
    await api.del('/api/push/subscribe', { endpoint })
  } catch {
    /* サーバー側は 404/410 でも掃除される。ブラウザ側の解除は続ける */
  }
  await sub.unsubscribe().catch(() => false)
}

/**
 * 起動時・設定画面表示時の整合: 所有者をサーバーに同期し、購読が無い/変わっていたら登録し直す。
 * 許可ダイアログは出さない（許可済みのときだけ購読する）。例外は投げない。
 */
export async function reconcile(publicKey: string | null): Promise<void> {
  try {
    const id = device.id()
    let owner = device.owner()
    let server: PushDevice | null = null
    if (owner) {
      server = await pushApi.putDevice(owner)
    } else {
      // 所有者が未設定なら、サーバーに登録があればそれを取り込む
      try {
        server = await pushApi.getDevice()
        if (server.deviceId === id) {
          device.setOwner(server.ownerMemberId)
          owner = server.ownerMemberId
        }
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 404)) throw e
      }
    }
    if (!owner || !hasPushApis() || Notification.permission !== 'granted') return
    let sub = await currentSubscription()
    if (!sub && wanted() && publicKey) {
      const reg = await registration()
      sub = (await reg?.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) })) ?? null
    }
    if (sub && (!server?.subscribed || device.endpoint() !== sub.endpoint)) await sendSubscription(sub)
  } catch {
    /* 通信失敗などは次の機会に */
  }
}

// ---- 通知履歴 ----

export const notificationsApi = {
  list: (memberId: string, cursor?: string | null, limit = 30) =>
    api.get<NotificationList>(
      `/api/notifications?memberId=${memberId}&limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    ),
  read: (memberId: string, body: { ids: string[] } | { all: true }) => api.post<{ ok: boolean; unread: number }>('/api/notifications/read', { memberId, ...body }),
}

/** アプリアイコンのバッジ（対応環境のみ） */
export function applyBadge(n: number): void {
  try {
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
    if (n > 0) void nav.setAppBadge?.(n)?.catch(() => undefined)
    else void nav.clearAppBadge?.()?.catch(() => undefined)
  } catch {
    /* 非対応 */
  }
}

// ---- 設定の保存（スイッチの連打を 1 回の PUT にまとめる）----

let queued: Partial<PushPrefs> = {}
let onSaveError: (e: unknown) => void = () => undefined
const flushPrefs = debounce(() => {
  const owner = device.owner()
  const patch = queued
  queued = {}
  if (!owner || Object.keys(patch).length === 0) return
  pushApi.putDevice(owner, patch).catch((e: unknown) => onSaveError(e))
}, 400)

export function savePrefsDebounced(patch: Partial<PushPrefs>, onError: (e: unknown) => void): void {
  queued = mergeQueued(queued, patch)
  onSaveError = onError
  flushPrefs()
}

function mergeQueued(a: Partial<PushPrefs>, b: Partial<PushPrefs>): Partial<PushPrefs> {
  return { ...a, ...b }
}
