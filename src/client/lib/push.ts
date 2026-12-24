/**
 * Web Push のクライアント側ロジック。
 * 純粋な関数（状態判定・設定のマージ・URL 変換など）と、端末 ID・所有者の localStorage 読み書きだけを持つ。
 * api.ts から読み込まれるので、ここから api.ts を読み込まないこと。
 */
import { DEFAULT_PUSH_PREFS, type PushPrefs } from '@shared/push'

const K = {
  deviceId: 'tabiwari.deviceId',
  deviceOwner: 'tabiwari.deviceOwner',
  endpoint: 'tabiwari.pushEndpoint',
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* 保存できなくても動作は続ける */
  }
}

export const OWNER_EVENT = 'tabiwari:device-owner'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (v: string | null | undefined): v is string => typeof v === 'string' && UUID_RE.test(v)

function newUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export const device = {
  /** 端末 ID（なければ作る） */
  id(): string {
    const cur = read(K.deviceId)
    if (isUuid(cur)) return cur
    const id = newUuid()
    write(K.deviceId, id)
    return id
  },
  /** 端末 ID（作らない。api.ts のヘッダ用） */
  peek: (): string | null => {
    const v = read(K.deviceId)
    return isUuid(v) ? v : null
  },
  /** この端末の所有者。表示目線（viewer）とは別 */
  owner: (): string | null => {
    const v = read(K.deviceOwner)
    return isUuid(v) ? v : null
  },
  setOwner: (id: string | null) => {
    write(K.deviceOwner, id)
    ;(globalThis as unknown as { dispatchEvent?: (e: Event) => boolean }).dispatchEvent?.(new Event(OWNER_EVENT))
  },
  /** 最後にサーバーへ登録した購読の endpoint（変化の検出用） */
  endpoint: (): string | null => read(K.endpoint),
  setEndpoint: (v: string | null) => write(K.endpoint, v),
}

// ---- 純粋ロジック ----

/** VAPID 公開鍵（URL-safe base64）→ applicationServerKey */
export function urlBase64ToUint8Array(b64: string): Uint8Array<ArrayBuffer> {
  const s = b64.trim().replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4))
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** 設定の部分更新を重ねる（未指定のキーは元のまま） */
export function mergePrefs(cur: PushPrefs, patch: Partial<PushPrefs>): PushPrefs {
  const out: PushPrefs = { ...cur }
  for (const k of Object.keys(DEFAULT_PUSH_PREFS) as (keyof PushPrefs)[]) {
    const v = patch[k]
    if (typeof v === 'boolean') out[k] = v
  }
  return out
}

/** 連続した呼び出しを最後の 1 回にまとめる */
export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number): ((...a: A) => void) & { cancel: () => void } {
  let t: ReturnType<typeof setTimeout> | null = null
  const d = (...a: A) => {
    if (t) clearTimeout(t)
    t = setTimeout(() => {
      t = null
      fn(...a)
    }, ms)
  }
  d.cancel = () => {
    if (t) clearTimeout(t)
    t = null
  }
  return d
}

/**
 * 通知の url（`/#/expense/:id` など。絶対 URL でも可）→ wouter の hash ルート（`/expense/:id`）。
 * 同じオリジン以外・解釈できないものはホーム（`/`）にする。
 */
export function urlToHashRoute(url: unknown, origin = 'https://tabiwari.invalid'): string {
  if (typeof url !== 'string') return '/'
  let u: URL
  try {
    u = new URL(url, origin)
  } catch {
    return '/'
  }
  if (u.origin !== origin) return '/'
  const h = u.hash.replace(/^#/, '')
  if (!h.startsWith('/')) return '/'
  return h
}

export function isIosLike(ua: string, platform: string, maxTouchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1)
}

export type PushStatus =
  /** このブラウザでは通知を使えない */
  | 'unsupported'
  /** iPhone: ホーム画面に追加してから開き直す必要がある */
  | 'needs-install'
  /** サーバーに送信の設定がない */
  | 'server-off'
  /** 通知を許可していない（まだ聞いていない） */
  | 'default'
  /** 許可が拒否されている */
  | 'denied'
  /** 許可済みで購読している */
  | 'subscribed'
  /** 許可済みだが購読がない（解除済み、失敗） */
  | 'unsubscribed'

export interface PushEnvInfo {
  /** ServiceWorker・PushManager・Notification がそろっているか */
  hasApis: boolean
  ios: boolean
  standalone: boolean
  permission: 'default' | 'granted' | 'denied' | 'unsupported'
  /** サーバーが送信できるか。未取得は null */
  configured: boolean | null
  hasSubscription: boolean
}

export function derivePushStatus(e: PushEnvInfo): PushStatus {
  // iPhone は、ホーム画面に追加したアプリの中でしか Push が使えない（API の有無より先に案内する）
  if (e.ios && !e.standalone) return 'needs-install'
  if (!e.hasApis || e.permission === 'unsupported') return 'unsupported'
  if (e.configured === false) return 'server-off'
  if (e.permission === 'denied') return 'denied'
  if (e.permission === 'default') return 'default'
  return e.hasSubscription ? 'subscribed' : 'unsubscribed'
}

/** 通知履歴の対象メンバー: 端末の所有者、なければ表示目線 */
export function recipientOf(owner: string | null, viewer: string | null, memberIds: readonly string[]): string | null {
  if (owner && memberIds.includes(owner)) return owner
  return viewer && memberIds.includes(viewer) ? viewer : null
}
