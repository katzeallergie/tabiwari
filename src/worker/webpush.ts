/**
 * Web Push の送信（Workers の Web Crypto のみ。依存なし）。
 * - 暗号化: RFC 8291（aes128gcm, RFC 8188）
 * - 送信元の認証: RFC 8292（VAPID, ES256 の JWT）
 * ログには endpoint・鍵・本文を出さない（このファイルは console を使わない）。
 */
const enc = new TextEncoder()

export function b64urlEncode(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function b64urlDecode(s: string): Uint8Array {
  const pad = '='.repeat((4 - (s.length % 4)) % 4)
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad)
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

/** 非圧縮 P-256 公開鍵（65 バイト, 先頭 0x04）→ JWK の x, y */
function rawPublicToXY(raw: Uint8Array): { x: string; y: string } {
  if (raw.length !== 65 || raw[0] !== 0x04) throw new Error('invalid P-256 public key')
  return { x: b64urlEncode(raw.slice(1, 33)), y: b64urlEncode(raw.slice(33, 65)) }
}

async function hkdf(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8))
}

export const RECORD_SIZE = 4096

export interface EphemeralKey {
  privateKey: CryptoKey
  /** 非圧縮の公開鍵 65 バイト */
  publicRaw: Uint8Array
}

export async function generateEphemeralKey(): Promise<EphemeralKey> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  return { privateKey: pair.privateKey, publicRaw: new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer) }
}

/** 既知の秘密鍵(32 バイトの d)と公開鍵から ECDH 鍵を作る（テストベクタの検証用） */
export async function ephemeralKeyFromRaw(privateD: Uint8Array, publicRaw: Uint8Array): Promise<EphemeralKey> {
  const { x, y } = rawPublicToXY(publicRaw)
  const privateKey = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', d: b64urlEncode(privateD), x, y },
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits'],
  )
  return { privateKey, publicRaw }
}

/**
 * RFC 8291 §3.4 の暗号化。aes128gcm の本文（ヘッダ + 単一レコード）を返す。
 * @param uaPublic 購読の p256dh（65 バイト）
 * @param authSecret 購読の auth（16 バイト）
 */
export async function encryptPayload(
  plaintext: Uint8Array,
  uaPublic: Uint8Array,
  authSecret: Uint8Array,
  opts: { salt?: Uint8Array; ephemeral?: EphemeralKey } = {},
): Promise<Uint8Array> {
  if (plaintext.length > RECORD_SIZE - 17 - 1) throw new Error('payload too large')
  const eph = opts.ephemeral ?? (await generateEphemeralKey())
  const salt = opts.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const { x, y } = rawPublicToXY(uaPublic)
  const uaKey = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x, y }, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, eph.privateKey, 256))
  const keyInfo = concat(enc.encode('WebPush: info\0'), uaPublic, eph.publicRaw)
  const ikm = await hkdf(ecdh, authSecret, keyInfo, 32)
  const cek = await hkdf(ikm, salt, enc.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(ikm, salt, enc.encode('Content-Encoding: nonce\0'), 12)
  // 区切りバイト 0x02 = 最後のレコード
  const record = concat(plaintext, new Uint8Array([2]))
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, record))
  const header = new Uint8Array(21 + eph.publicRaw.length)
  header.set(salt, 0)
  new DataView(header.buffer).setUint32(16, RECORD_SIZE, false)
  header[20] = eph.publicRaw.length
  header.set(eph.publicRaw, 21)
  return concat(header, cipher)
}

// ---- VAPID (RFC 8292) ----

export interface VapidKeys {
  /** 非圧縮公開鍵の base64url（65 バイト） */
  publicKey: string
  /** 秘密鍵 d の base64url（32 バイト） */
  privateKey: string
  /** https:// の URL か mailto: */
  subject: string
}

async function importVapidPrivate(v: VapidKeys): Promise<CryptoKey> {
  const { x, y } = rawPublicToXY(b64urlDecode(v.publicKey))
  return crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d: v.privateKey, x, y }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
}

/** Authorization ヘッダの値（`vapid t=<JWT>, k=<公開鍵>`）。JWT の有効期限は 12 時間 */
export async function vapidAuthorization(endpoint: string, v: VapidKeys, nowSec = Math.floor(Date.now() / 1000)): Promise<string> {
  const aud = new URL(endpoint).origin
  const head = b64urlEncode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const claims = b64urlEncode(enc.encode(JSON.stringify({ aud, exp: nowSec + 12 * 3600, sub: v.subject })))
  const input = `${head}.${claims}`
  // Web Crypto の ECDSA は r||s の 64 バイト（JWT の ES256 の形式）を返す
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await importVapidPrivate(v), enc.encode(input)))
  return `vapid t=${input}.${b64urlEncode(sig)}, k=${v.publicKey}`
}

// ---- 送信 ----

export interface PushTarget {
  endpoint: string
  p256dh: string
  auth: string
}

/** ok: 受理(2xx) / gone: 購読が無効(404,410) / retry: 一時的な失敗(429,5xx,通信失敗) / fail: 再試行しても直らない失敗 */
export type PushResult = 'ok' | 'gone' | 'retry' | 'fail'

export interface SendOptions {
  /** 秒。端末がオフラインの間、プッシュサービスが保持する時間 */
  ttl: number
  urgency?: 'very-low' | 'low' | 'normal' | 'high'
  fetchImpl?: typeof fetch
  now?: number
}

const PUSH_HOSTS = new Set(['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'])
const PUSH_SUFFIXES = ['.push.apple.com', '.notify.windows.com', '.push.services.mozilla.com']

/**
 * 購読の endpoint はクライアントから届く値。Worker が任意の URL へ POST しない（SSRF 対策）よう、
 * https・ポート指定なし・認証情報なし・既知のプッシュサービスのホストだけを許可する。
 */
export function isAllowedPushEndpoint(raw: string): boolean {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return false
  }
  if (u.protocol !== 'https:' || u.port !== '' || u.username !== '' || u.password !== '') return false
  const host = u.hostname.toLowerCase().replace(/\.$/, '')
  return PUSH_HOSTS.has(host) || PUSH_SUFFIXES.some((x) => host.endsWith(x) && host.length > x.length)
}

export function classifyStatus(status: number): PushResult {
  if (status >= 200 && status < 300) return 'ok'
  if (status === 404 || status === 410) return 'gone'
  if (status === 429 || status >= 500) return 'retry'
  return 'fail'
}

/** 1 回の送信。例外は投げず、結果を分類して返す */
export async function sendWebPush(target: PushTarget, payload: string, vapid: VapidKeys, opts: SendOptions): Promise<PushResult> {
  if (!isAllowedPushEndpoint(target.endpoint)) return 'fail'
  let body: Uint8Array
  let authorization: string
  try {
    body = await encryptPayload(enc.encode(payload), b64urlDecode(target.p256dh), b64urlDecode(target.auth))
    authorization = await vapidAuthorization(target.endpoint, vapid, opts.now)
  } catch {
    // 購読の鍵やVAPID鍵が壊れている。再試行しても直らない
    return 'fail'
  }
  try {
    const res = await (opts.fetchImpl ?? fetch)(target.endpoint, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        Authorization: authorization,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(opts.ttl),
        Urgency: opts.urgency ?? 'normal',
      },
      body,
    })
    // 応答本文は読まない（保持しない・ログに出さない）
    void res.body?.cancel().catch(() => undefined)
    return classifyStatus(res.status)
  } catch {
    return 'retry'
  }
}
