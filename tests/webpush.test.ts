import { describe, expect, it } from 'vitest'
import {
  b64urlDecode,
  b64urlEncode,
  classifyStatus,
  encryptPayload,
  ephemeralKeyFromRaw,
  isAllowedPushEndpoint,
  sendWebPush,
  vapidAuthorization,
  type VapidKeys,
} from '../src/worker/webpush'
import { decryptForTest, makeUserAgent, makeVapid } from './helpers/push'

describe('RFC 8291 付録A のテストベクタ', () => {
  const plaintext = 'When I grow up, I want to be a watermelon'
  const asPrivate = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'
  const asPublic = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'
  const uaPublic = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
  const authSecret = 'BTBZMqHH6r4Tts7J_aSIgg'
  const salt = 'DGv6ra1nlYgDCS1FRnbzlw'
  const expected =
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'

  it('暗号化の出力が付録A と一致する', async () => {
    const eph = await ephemeralKeyFromRaw(b64urlDecode(asPrivate), b64urlDecode(asPublic))
    const out = await encryptPayload(new TextEncoder().encode(plaintext), b64urlDecode(uaPublic), b64urlDecode(authSecret), {
      salt: b64urlDecode(salt),
      ephemeral: eph,
    })
    expect(b64urlEncode(out)).toBe(expected)
  })

  it('毎回違う salt・一時鍵を使い、受信側の鍵で復号できる', async () => {
    const ua = await makeUserAgent()
    const a = await encryptPayload(new TextEncoder().encode('こんにちは🐾'), ua.publicRaw, ua.auth)
    const b = await encryptPayload(new TextEncoder().encode('こんにちは🐾'), ua.publicRaw, ua.auth)
    expect(b64urlEncode(a)).not.toBe(b64urlEncode(b))
    expect(await decryptForTest(a, ua)).toBe('こんにちは🐾')
  })
})

describe('VAPID (RFC 8292)', () => {
  it('ES256 の JWT が公開鍵で検証でき、aud / exp / sub が正しい', async () => {
    const v = await makeVapid()
    const now = 1_800_000_000
    const h = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', v, now)
    const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(h)
    expect(m).not.toBeNull()
    const [, head, claims, sig, k] = m!
    expect(k).toBe(v.publicKey)
    expect(JSON.parse(new TextDecoder().decode(b64urlDecode(head)))).toEqual({ typ: 'JWT', alg: 'ES256' })
    expect(JSON.parse(new TextDecoder().decode(b64urlDecode(claims)))).toEqual({ aud: 'https://fcm.googleapis.com', exp: now + 12 * 3600, sub: v.subject })
    const pub = await crypto.subtle.importKey('raw', b64urlDecode(v.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, b64urlDecode(sig), new TextEncoder().encode(`${head}.${claims}`))
    expect(ok).toBe(true)
  })
})

describe('endpoint の許可リスト（SSRF 対策）', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/QAbc',
    'https://xyz.push.apple.com/abc',
    'https://wns2-par02p.notify.windows.com/w/?token=abc',
    'https://autopush.push.services.mozilla.com/x',
    'https://FCM.googleapis.com./fcm/send/abc',
  ])('許可: %s', (u) => expect(isAllowedPushEndpoint(u)).toBe(true))

  it.each([
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com:8443/fcm/send/abc',
    'https://evil.example.com/',
    'https://fcm.googleapis.com.evil.com/',
    'https://user:pass@fcm.googleapis.com/',
    'https://169.254.169.254/',
    'https://localhost/',
    'https://push.apple.com/',
    'https://evilpush.apple.com.example/',
    'https://notify.windows.com/',
    'not a url',
    'ftp://fcm.googleapis.com/',
  ])('拒否: %s', (u) => expect(isAllowedPushEndpoint(u)).toBe(false))
})

describe('sendWebPush', () => {
  const respond = (status: number, headers?: Record<string, string>) => (async () => new Response(null, { status, headers })) as unknown as typeof fetch

  async function setup() {
    const ua = await makeUserAgent()
    const vapid: VapidKeys = await makeVapid()
    return { ua, vapid, target: { endpoint: 'https://fcm.googleapis.com/fcm/send/secret-token', p256dh: b64urlEncode(ua.publicRaw), auth: b64urlEncode(ua.auth) } }
  }

  it('結果を ok / gone / retry / fail に分類する', () => {
    expect([201, 200, 202].map(classifyStatus)).toEqual(['ok', 'ok', 'ok'])
    expect([404, 410].map(classifyStatus)).toEqual(['gone', 'gone'])
    expect([429, 500, 502, 503].map(classifyStatus)).toEqual(['retry', 'retry', 'retry', 'retry'])
    expect([400, 401, 403, 413, 301, 302].map(classifyStatus)).toEqual(['fail', 'fail', 'fail', 'fail', 'fail', 'fail'])
  })

  it('TTL・Urgency・VAPID・暗号化ヘッダを付け、本文は復号できる。リダイレクトは追わない', async () => {
    const { ua, vapid, target } = await setup()
    let seen: RequestInit | undefined
    const r = await sendWebPush(target, '{"title":"x"}', vapid, {
      ttl: 3600,
      urgency: 'high',
      fetchImpl: (async (_url: string, init: RequestInit) => {
        seen = init
        return new Response(null, { status: 201 })
      }) as unknown as typeof fetch,
    })
    expect(r).toBe('ok')
    const h = seen!.headers as Record<string, string>
    expect(h.TTL).toBe('3600')
    expect(h.Urgency).toBe('high')
    expect(h['Content-Encoding']).toBe('aes128gcm')
    expect(h.Authorization).toMatch(/^vapid t=.+, k=/)
    expect(seen!.redirect).toBe('manual')
    expect(await decryptForTest(seen!.body as Uint8Array, ua)).toBe('{"title":"x"}')
  })

  it('404/410 は gone、429/5xx は retry、通信失敗も retry', async () => {
    const { vapid, target } = await setup()
    const run = (f: typeof fetch) => sendWebPush(target, 'x', vapid, { ttl: 60, fetchImpl: f })
    expect(await run(respond(404))).toBe('gone')
    expect(await run(respond(410))).toBe('gone')
    expect(await run(respond(429))).toBe('retry')
    expect(await run(respond(503))).toBe('retry')
    expect(await run((async () => Promise.reject(new TypeError('network'))) as unknown as typeof fetch)).toBe('retry')
  })

  it('リダイレクト応答は fail（追わない）', async () => {
    const { vapid, target } = await setup()
    expect(await sendWebPush(target, 'x', vapid, { ttl: 60, fetchImpl: respond(302, { location: 'https://evil.example.com/' }) })).toBe('fail')
  })

  it('許可されない endpoint には fetch せず fail', async () => {
    const { vapid, target } = await setup()
    let called = 0
    const f = (async () => {
      called++
      return new Response(null, { status: 201 })
    }) as unknown as typeof fetch
    for (const endpoint of ['https://evil.example.com/', 'http://fcm.googleapis.com/x', 'https://169.254.169.254/', 'https://fcm.googleapis.com:444/x']) {
      expect(await sendWebPush({ ...target, endpoint }, 'x', vapid, { ttl: 60, fetchImpl: f })).toBe('fail')
    }
    expect(called).toBe(0)
  })

  it('壊れた購読の鍵は fail（再試行しない）', async () => {
    const { vapid, target } = await setup()
    expect(await sendWebPush({ ...target, p256dh: 'AAAA' }, 'x', vapid, { ttl: 60, fetchImpl: respond(201) })).toBe('fail')
  })
})
