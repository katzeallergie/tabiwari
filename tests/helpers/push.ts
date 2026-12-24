import { b64urlDecode, b64urlEncode, type VapidKeys } from '../../src/worker/webpush'

export interface TestUserAgent {
  privateKey: CryptoKey
  /** 非圧縮公開鍵 65 バイト */
  publicRaw: Uint8Array
  auth: Uint8Array
}

/** 受信側（ブラウザ）の鍵と auth を作る */
export async function makeUserAgent(): Promise<TestUserAgent> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  return {
    privateKey: pair.privateKey,
    publicRaw: new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer),
    auth: crypto.getRandomValues(new Uint8Array(16)),
  }
}

export async function makeVapid(): Promise<VapidKeys> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const jwk = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey
  const pub = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer)
  return { publicKey: b64urlEncode(pub), privateKey: jwk.d as string, subject: 'https://tabiwari.example.test' }
}

async function hkdf(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8))
}

/** RFC 8291 の受信側の復号（テスト用）。送信側の実装とは別に書いてある */
export async function decryptForTest(body: Uint8Array, ua: TestUserAgent): Promise<string> {
  const enc = new TextEncoder()
  const salt = body.slice(0, 16)
  const idlen = body[20]
  const asPublic = body.slice(21, 21 + idlen)
  const cipher = body.slice(21 + idlen)
  const x = b64urlEncode(asPublic.slice(1, 33))
  const y = b64urlEncode(asPublic.slice(33, 65))
  const asKey = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x, y }, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, ua.privateKey, 256))
  const info = new Uint8Array([...enc.encode('WebPush: info\0'), ...ua.publicRaw, ...asPublic])
  const ikm = await hkdf(ecdh, ua.auth, info, 32)
  const cek = await hkdf(ikm, salt, enc.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(ikm, salt, enc.encode('Content-Encoding: nonce\0'), 12)
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt'])
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aes, cipher))
  let end = plain.length
  while (end > 0 && plain[end - 1] === 0) end--
  if (plain[end - 1] !== 2) throw new Error('bad padding delimiter')
  return new TextDecoder().decode(plain.slice(0, end - 1))
}

export { b64urlDecode, b64urlEncode }
