const enc = new TextEncoder()

function b64url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromB64url(s: string): Uint8Array {
  const pad = '='.repeat((4 - (s.length % 4)) % 4)
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad)
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ])
}

async function hmac(secret: string, data: string): Promise<Uint8Array> {
  const key = await hmacKey(secret)
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)))
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

/** パスコードの照合。HMACで長さを揃えてから定数時間で比較する。 */
export async function checkPasscode(input: string, expected: string, secret: string): Promise<boolean> {
  const [a, b] = await Promise.all([hmac(secret, `pass:${input}`), hmac(secret, `pass:${expected}`)])
  return constantTimeEqual(a, b)
}

export const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 60

export async function signSession(secret: string, nowMs = Date.now()): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify({ exp: nowMs + SESSION_MAX_AGE_SEC * 1000 })))
  const sig = b64url(await hmac(secret, `session:${payload}`))
  return `${payload}.${sig}`
}

export async function verifySession(secret: string, token: string | undefined, nowMs = Date.now()): Promise<boolean> {
  if (!token) return false
  const [payload, sig] = token.split('.')
  if (!payload || !sig) return false
  const expected = await hmac(secret, `session:${payload}`)
  let given: Uint8Array
  try {
    given = fromB64url(sig)
  } catch {
    return false
  }
  if (!constantTimeEqual(expected, given)) return false
  try {
    const { exp } = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as { exp: number }
    return typeof exp === 'number' && exp > nowMs
  } catch {
    return false
  }
}
