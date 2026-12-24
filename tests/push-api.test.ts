import { readFileSync } from 'node:fs'
import path from 'node:path'
import { Miniflare } from 'miniflare'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { splitAmount, summarize } from '../src/shared/calc'
import type { NotificationList, PushDevice, PushPayload } from '../src/shared/push'
import type { AppState, Expense } from '../src/shared/types'
import { createApp, type Env } from '../src/worker/app'
import { b64urlEncode } from '../src/worker/webpush'
import { decryptForTest, makeUserAgent, makeVapid, type TestUserAgent } from './helpers/push'

const A = '00000000-0000-4000-8000-0000000000a1' // たつひこ
const B = '00000000-0000-4000-8000-0000000000a2' // ちか
const CAT = '00000000-0000-4000-8000-0000000ca001'
const CAT2 = '00000000-0000-4000-8000-0000000ca002'
const DEV_A = '11111111-1111-4111-8111-1111111111a1'
const DEV_A2 = '11111111-1111-4111-8111-1111111111a2'
const DEV_B = '11111111-1111-4111-8111-1111111111b1'
const PASS = 'test-passcode-for-vitest-0123456789'
const SECRET = 'test-session-secret-for-vitest-0123456789abcdef'
const FILES = ['0001_init.sql', '0002_wallets.sql', '0003_kot_draws.sql', '0004_classification.sql', '0005_push.sql', '0006_finale.sql']
const BASE = 'https://tabiwari.example.com'
const H = { 'content-type': 'application/json', 'x-requested-with': 'tabiwari' }
const tok = (d: string) => `https://fcm.googleapis.com/fcm/send/${d}-secret-token`

type Db = { prepare(q: string): { run(): Promise<unknown> } }
async function applyMigration(db: Db, file: string) {
  const sql = readFileSync(path.join(import.meta.dirname, '../migrations', file), 'utf8')
  const stmts = sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
  for (const s of stmts) await db.prepare(s).run()
}

interface Pushed {
  endpoint: string
  payload: PushPayload
  headers: Record<string, string>
}
let mf: Miniflare
let env: Env
let pushed: Pushed[] = []
let calls: Record<string, number> = {}
let sleeps: number[] = []
let behavior: (endpoint: string) => number | 'throw' = () => 201
const uas = new Map<string, TestUserAgent>()

const mockFetch = (async (url: string, init: RequestInit) => {
  calls[url] = (calls[url] ?? 0) + 1
  const b = behavior(url)
  if (b === 'throw') throw new TypeError('network down')
  if (b === 201) {
    const ua = uas.get(url)!
    pushed.push({ endpoint: url, payload: JSON.parse(await decryptForTest(init.body as Uint8Array, ua)) as PushPayload, headers: init.headers as Record<string, string> })
  }
  return new Response(null, { status: b })
}) as unknown as typeof fetch

const app = createApp({ push: { fetchImpl: mockFetch, sleep: async (ms) => void sleeps.push(ms), reactionRng: () => 0.3 } })

beforeAll(async () => {
  mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("ok") } }', d1Databases: { DB: 'push-test-db' } })
  const db = await mf.getD1Database('DB')
  for (const f of FILES) await applyMigration(db, f)
  for (const [id, name, i] of [[CAT, '食事', 0], [CAT2, '交通', 1]] as const) {
    await db
      .prepare("INSERT INTO categories (id, trip_id, name, emoji, color, sort_order, created_at) SELECT ?, id, ?, NULL, '#0f5a4b', ?, '2026-01-01T00:00:00.000Z' FROM trips LIMIT 1")
      .bind(id, name, i)
      .run()
  }
  const v = await makeVapid()
  env = { DB: db as unknown as D1Database, PASSCODE: PASS, SESSION_SECRET: SECRET, VAPID_PUBLIC_KEY: v.publicKey, VAPID_PRIVATE_KEY: v.privateKey, VAPID_SUBJECT: v.subject }
})
afterAll(async () => {
  await mf?.dispose()
})
beforeEach(async () => {
  await env.DB.batch(
    ['expenses', 'currency_exchanges', 'exchange_rate_settings', 'kot_draws', 'notifications', 'push_devices', 'push_subscriptions', 'expense_tags'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
  )
  pushed = []
  calls = {}
  sleeps = []
  behavior = () => 201
})

async function login(): Promise<string> {
  const res = await app.request(`${BASE}/api/login`, { method: 'POST', headers: H, body: JSON.stringify({ passcode: PASS }) }, env)
  return (res.headers.get('set-cookie') ?? '').split(';')[0]
}
async function call(cookie: string, method: string, p: string, body?: unknown, device?: string) {
  return app.request(
    `${BASE}${p}`,
    { method, headers: { ...H, cookie, ...(device ? { 'x-device-id': device } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) },
    env,
  )
}
async function register(cookie: string, deviceId: string, owner: string, prefs?: Record<string, boolean>) {
  const res = await call(cookie, 'PUT', '/api/push/device', { deviceId, ownerMemberId: owner, prefs })
  expect(res.status).toBe(200)
  return (await res.json()) as PushDevice
}
async function subscribe(cookie: string, deviceId: string, tag = deviceId) {
  const ua = await makeUserAgent()
  const endpoint = tok(tag)
  uas.set(endpoint, ua)
  const res = await call(cookie, 'POST', '/api/push/subscribe', {
    deviceId,
    subscription: { endpoint, keys: { p256dh: b64urlEncode(ua.publicRaw), auth: b64urlEncode(ua.auth) } },
  })
  expect(res.status).toBe(200)
  return endpoint
}
/** A=たつひこ(DEV_A)、B=ちか(DEV_B) の 2 台を登録・購読する */
async function setupTwo(cookie: string, prefsA?: Record<string, boolean>, prefsB?: Record<string, boolean>) {
  await register(cookie, DEV_A, A, prefsA)
  await register(cookie, DEV_B, B, prefsB)
  return { epA: await subscribe(cookie, DEV_A), epB: await subscribe(cookie, DEV_B) }
}

const expenseBody = (over: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(),
  payerId: A,
  date: '2026-12-21',
  title: 'ランチ',
  method: 'card',
  currency: 'EUR',
  amount: 3200,
  confirmedJpy: 5600,
  shares: { [A]: 50, [B]: 50 },
  categoryId: CAT,
  ...over,
})
type Created = Expense & { kot?: { message?: { id: string; text: string } } }
async function create(cookie: string, over: Record<string, unknown> = {}, device?: string) {
  const body = expenseBody(over)
  const res = await call(cookie, 'POST', '/api/expenses', body, device)
  return { status: res.status, body, json: (await res.json()) as Created }
}
async function state(cookie: string): Promise<AppState> {
  return (await (await call(cookie, 'GET', '/api/state')).json()) as AppState
}
async function noteRows(where = '1=1') {
  return (await env.DB.prepare(`SELECT * FROM notifications WHERE ${where} ORDER BY created_at, id`).all<Record<string, string | null>>()).results
}
const to = (member: string) => pushed.filter((p) => p.endpoint === (member === A ? tok(DEV_A) : tok(DEV_B)))
const failureCount = async (endpoint: string) =>
  (await env.DB.prepare('SELECT failure_count FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).first<{ failure_count: number }>())!.failure_count

describe('認可・設定', () => {
  it('未認証はすべて 401', async () => {
    const reqs: [string, string, unknown?][] = [
      ['GET', '/api/push/config'],
      ['PUT', '/api/push/device', { deviceId: DEV_A, ownerMemberId: A }],
      ['GET', `/api/push/device/${DEV_A}`],
      ['POST', '/api/push/subscribe', {}],
      ['DELETE', '/api/push/subscribe', {}],
      ['POST', '/api/push/test', {}],
      ['GET', '/api/notifications'],
      ['POST', '/api/notifications/read', { all: true }],
    ]
    for (const [m, p, b] of reqs) {
      const res = await app.request(`${BASE}${p}`, { method: m, headers: H, body: b === undefined ? undefined : JSON.stringify(b) }, env)
      expect(res.status, `${m} ${p}`).toBe(401)
    }
  })

  it('config: 鍵がそろっていれば configured。秘密鍵が無ければ false で秘密鍵は返さない', async () => {
    const cookie = await login()
    const ok = (await (await call(cookie, 'GET', '/api/push/config')).json()) as { publicKey: string; configured: boolean }
    expect(ok).toEqual({ publicKey: env.VAPID_PUBLIC_KEY, configured: true })
    const noKey = { ...env, VAPID_PRIVATE_KEY: undefined }
    const res = await app.request(`${BASE}/api/push/config`, { headers: { ...H, cookie } }, noKey)
    const body = (await res.json()) as { configured: boolean }
    expect(body.configured).toBe(false)
    expect(JSON.stringify(body)).not.toContain(env.VAPID_PRIVATE_KEY!)
  })

  it('端末の登録・所有者変更・設定の部分更新は冪等', async () => {
    const cookie = await login()
    const d1 = await register(cookie, DEV_A, A)
    expect(d1).toMatchObject({ deviceId: DEV_A, ownerMemberId: A, subscribed: false })
    expect(d1.prefs).toEqual({ notifyAdded: true, notifyChanged: true, notifySettled: true, notifySelf: false, showAmount: true, showReaction: true })
    const d2 = await register(cookie, DEV_A, B, { showAmount: false })
    expect(d2.ownerMemberId).toBe(B)
    expect(d2.prefs.showAmount).toBe(false)
    const d3 = await register(cookie, DEV_A, B, { notifySelf: true })
    expect(d3.prefs).toMatchObject({ showAmount: false, notifySelf: true })
    expect(((await (await call(cookie, 'GET', `/api/push/device/${DEV_A}`)).json()) as PushDevice).ownerMemberId).toBe(B)
    expect((await call(cookie, 'GET', `/api/push/device/${DEV_B}`)).status).toBe(404)
    expect((await call(cookie, 'PUT', '/api/push/device', { deviceId: DEV_A, ownerMemberId: crypto.randomUUID() })).status).toBe(400)
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM push_devices').first<{ n: number }>())!.n).toBe(1)
  })

  it('購読の登録・置き換え・解除。許可外の endpoint・不正な鍵・未登録端末は拒否', async () => {
    const cookie = await login()
    await register(cookie, DEV_A, A)
    const ua = await makeUserAgent()
    const keys = { p256dh: b64urlEncode(ua.publicRaw), auth: b64urlEncode(ua.auth) }
    const sub = (endpoint: string, k = keys, deviceId = DEV_A) => call(cookie, 'POST', '/api/push/subscribe', { deviceId, subscription: { endpoint, keys: k } })
    for (const bad of [
      'https://evil.example.com/x',
      'http://fcm.googleapis.com/x',
      'https://fcm.googleapis.com.evil.com/',
      'https://169.254.169.254/',
      'https://localhost/',
      'https://u:p@fcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
    ]) {
      expect((await sub(bad)).status, bad).toBe(400)
    }
    expect((await sub(tok('x'), { p256dh: 'A'.repeat(87), auth: keys.auth })).status).toBe(400)
    expect((await sub(tok('x'), keys, DEV_B)).status).toBe(404)
    expect((await sub(tok('one'))).status).toBe(200)
    expect((await sub(tok('two'))).status).toBe(200) // 再購読: 端末の購読は 1 つ
    expect((await env.DB.prepare('SELECT endpoint FROM push_subscriptions').all<{ endpoint: string }>()).results.map((r) => r.endpoint)).toEqual([tok('two')])
    expect(((await (await call(cookie, 'GET', `/api/push/device/${DEV_A}`)).json()) as PushDevice).subscribed).toBe(true)
    expect((await call(cookie, 'DELETE', '/api/push/subscribe', { endpoint: tok('two') })).status).toBe(200)
    expect((await call(cookie, 'DELETE', '/api/push/subscribe', { endpoint: tok('two') })).status).toBe(200) // 冪等
    expect(((await (await call(cookie, 'GET', `/api/push/device/${DEV_A}`)).json()) as PushDevice).subscribed).toBe(false)
  })

  it('テスト通知: 購読済みの端末に届き、支出情報は含まない。履歴には残らない', async () => {
    const cookie = await login()
    await register(cookie, DEV_A, A)
    expect((await call(cookie, 'POST', '/api/push/test', { deviceId: DEV_A })).status).toBe(409) // 購読なし
    await subscribe(cookie, DEV_A)
    const res = await call(cookie, 'POST', '/api/push/test', { deviceId: DEV_A })
    expect(res.status).toBe(200)
    expect(((await res.json()) as { ok: boolean }).ok).toBe(true)
    expect(pushed).toHaveLength(1)
    expect(pushed[0].payload).toMatchObject({ kind: 'test', notificationId: null, url: '/#/' })
    expect(pushed[0].headers.TTL).toBe('600')
    expect((await noteRows()).length).toBe(0)
    expect((await call(cookie, 'POST', '/api/push/test', { deviceId: DEV_B })).status).toBe(404)
  })
})

describe('通知先と文面', () => {
  it('追加: 本人以外に通知。タイトル・金額・負担額・ひとこと・url・unread。登録者のひとことと同じ', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    const { status, json } = await create(cookie, {}, DEV_A)
    expect(status).toBe(201)
    expect(to(A)).toHaveLength(0) // 操作者本人には送らない
    expect(to(B)).toHaveLength(1)
    const p = to(B)[0].payload
    const msg = json.kot!.message!
    expect(p.title).toBe('たつひこがランチを追加しました')
    expect(p.body).toBe(`€32.00（¥5,600）｜あなたの負担 ¥2,800\n🐾 ${msg.text}`)
    expect(p).toMatchObject({ url: `/#/expense/${json.id}`, unread: 2 /* 最初の支出のマイルストーン通知を含む */, kind: 'expense_added' })
    const row = (await noteRows(`recipient_member_id = '${B}' AND kind = 'expense_added'`))[0]
    expect(row.id).toBe(p.notificationId)
    expect(row.reaction_id).toBe(msg.id)
    expect((await env.DB.prepare('SELECT message_id FROM kot_draws WHERE expense_id = ?').bind(json.id).first<{ message_id: string }>())!.message_id).toBe(msg.id)
    expect(to(B)[0].headers.TTL).toBe('21600')
  })

  it('自分の操作も通知する設定の端末には、操作者本人にも届く（その人の負担額で）', async () => {
    const cookie = await login()
    await setupTwo(cookie, { notifySelf: true })
    await create(cookie, { shares: { [A]: 60, [B]: 40 } }, DEV_A)
    expect(to(A)[0].payload.body).toContain('あなたの負担 ¥3,360')
    expect(to(B)[0].payload.body).toContain('あなたの負担 ¥2,240')
    expect(await noteRows()).toHaveLength(2)
  })

  it('受信者別の負担額が calc（splitAmount / summarize）と一致する: 50:50 以外・複数通貨・暫定・換算待ち', async () => {
    const cookie = await login()
    await setupTwo(cookie, { notifySelf: true })
    await call(cookie, 'PUT', '/api/rates/CZK', { rateMicro: 6_500_000 }) // 1 Kč = 6.5 円（暫定レート）
    const cases = [
      { currency: 'EUR', amount: 3333, confirmedJpy: 5001, shares: { [A]: 70, [B]: 30 } }, // 確定
      { currency: 'CZK', amount: 12345, confirmedJpy: null, shares: { [A]: 33, [B]: 67 } }, // 暫定
      { currency: 'JPY', amount: 1001, confirmedJpy: null, shares: { [A]: 0, [B]: 100 }, method: 'cash' },
      { currency: 'EUR', amount: 999, confirmedJpy: null, shares: { [A]: 50, [B]: 50 } }, // 換算待ち（レートなし）
    ]
    const ids: string[] = []
    for (const c of cases) ids.push((await create(cookie, { title: `t${ids.length}`, ...c }, DEV_A)).body.id)
    const st = await state(cookie)
    const sum = summarize(st)
    const order = st.members.map((m) => m.id)
    for (let i = 0; i < cases.length; i++) {
      const view = sum.views.find((v) => v.expense.id === ids[i])!
      for (const [member, dev] of [[A, DEV_A], [B, DEV_B]] as const) {
        const body = pushed.find((p) => p.payload.url === `/#/expense/${ids[i]}` && p.endpoint === tok(dev))!.payload.body
        if (view.conv.jpy === null) {
          expect(body).toContain('円換算は確定後')
          expect(body).not.toContain('あなたの負担')
        } else {
          const mine = splitAmount(view.conv.jpy, view.expense.shares, order)[member]
          const mark = view.conv.status === 'provisional' ? '暫定 ' : ''
          expect(body).toContain(`あなたの負担 ${mark}¥${mine.toLocaleString('ja-JP')}`)
        }
      }
    }
    expect(pushed.find((p) => p.payload.url.endsWith(ids[1]))!.payload.body).toContain('暫定')
  })

  it('端末の設定: 金額なし・ひとことなし・種類オフ。履歴は常に残る', async () => {
    const cookie = await login()
    await register(cookie, DEV_A, A)
    await register(cookie, DEV_B, B, { showAmount: false })
    await register(cookie, DEV_A2, B, { showReaction: false })
    await subscribe(cookie, DEV_B)
    await subscribe(cookie, DEV_A2)
    await create(cookie, {}, DEV_A)
    const noAmount = pushed.find((p) => p.endpoint === tok(DEV_B))!.payload.body
    expect(noAmount.startsWith('🐾 ')).toBe(true)
    expect(noAmount).not.toContain('€')
    expect(pushed.find((p) => p.endpoint === tok(DEV_A2))!.payload.body).toBe('€32.00（¥5,600）｜あなたの負担 ¥2,800')
    // 追加通知をオフ
    await register(cookie, DEV_B, B, { notifyAdded: false })
    pushed = []
    await create(cookie, {}, DEV_A)
    expect(pushed.filter((p) => p.endpoint === tok(DEV_B))).toHaveLength(0)
    expect(pushed.filter((p) => p.endpoint === tok(DEV_A2))).toHaveLength(1)
    expect(await noteRows(`recipient_member_id = '${B}'`)).toHaveLength(2)
  })

  it('端末が未登録（x-device-id なし・不明）の操作は全員に「だれかが」', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    await create(cookie, {})
    await create(cookie, {}, '99999999-9999-4999-8999-999999999999')
    expect(pushed).toHaveLength(4)
    expect(pushed.every((p) => p.payload.title === 'だれかがランチを追加しました')).toBe(true)
  })

  it('操作者は端末の所有者で決まる（支払者や表示目線ではない）。所有者を変えると操作者も変わる', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    // payer が B の支出でも、操作者は端末(A)の所有者
    await create(cookie, { payerId: B }, DEV_A)
    expect(to(B)[0].payload.title).toBe('たつひこがランチを追加しました')
    expect(to(A)).toHaveLength(0)
    await register(cookie, DEV_A, B) // この端末の所有者を B に変更
    pushed = []
    await create(cookie, {}, DEV_A)
    expect((await noteRows()).at(-1)!.title).toBe('ちかがランチを追加しました')
    expect(to(A)).toHaveLength(0)
  })

  it('別の旅行の端末には通知せず、操作者にもならない', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    const foreign = '22222222-2222-4222-8222-222222222222'
    await env.DB.prepare("INSERT INTO push_devices (id, trip_id, owner_member_id, prefs, created_at, last_seen_at) VALUES (?, 'other-trip', ?, '{}', 'x', 'x')").bind(foreign, A).run()
    await env.DB.prepare("INSERT INTO push_subscriptions (endpoint, device_id, p256dh, auth, created_at) VALUES (?, ?, 'a', 'b', 'x')").bind(tok('foreign'), foreign).run()
    await create(cookie, {}, foreign) // 別旅行の端末 → 操作者不明
    expect(calls[tok('foreign')]).toBeUndefined()
    expect(pushed.every((p) => p.payload.title.startsWith('だれかが'))).toBe(true)
    expect((await noteRows()).every((r) => r.trip_id !== 'other-trip')).toBe(true)
  })
})

describe('重複防止', () => {
  it('同じ支出の再送・同時リクエストで通知は 1 回だけ', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    const body = expenseBody()
    expect((await call(cookie, 'POST', '/api/expenses', body, DEV_A)).status).toBe(201)
    for (let i = 0; i < 2; i++) expect((await call(cookie, 'POST', '/api/expenses', body, DEV_A)).status).toBe(201)
    expect(pushed).toHaveLength(1)
    const body2 = expenseBody()
    const rs = await Promise.all([1, 2, 3, 4].map(() => call(cookie, 'POST', '/api/expenses', body2, DEV_A)))
    expect(rs.every((r) => r.status === 201)).toBe(true)
    expect(pushed).toHaveLength(2)
    expect(await noteRows()).toHaveLength(2)
  })
})

describe('変更・削除', () => {
  const put = async (cookie: string, e: Created, over: Record<string, unknown>, device = DEV_A) => {
    const { id, payerId, date, title, method, currency, amount, confirmedJpy, shares, categoryId, version } = e
    const res = await call(cookie, 'PUT', `/api/expenses/${id}`, { id, payerId, date, title, method, currency, amount, confirmedJpy, shares, categoryId, expectedVersion: version, ...over }, device)
    expect(res.status).toBe(200)
    return (await res.json()) as Created
  }

  it('金額・通貨 / 支払者 / 負担割合の変更だけ通知。名称・分類・日付のみは通知しない', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    let e = (await create(cookie, {}, DEV_A)).json
    pushed = []
    e = await put(cookie, e, { title: 'ランチ（改）' })
    e = await put(cookie, e, { categoryId: CAT2 })
    e = await put(cookie, e, { date: '2026-12-22' })
    e = await put(cookie, e, { shares: { [A]: 50, [B]: 50 } }) // 同じ値
    expect(pushed).toHaveLength(0)
    e = await put(cookie, e, { amount: 4000, confirmedJpy: 7000 })
    expect(pushed.at(-1)!.payload.title).toBe('たつひこがランチ（改）を変更しました')
    expect(pushed.at(-1)!.payload.body).toContain('€40.00（¥7,000）')
    e = await put(cookie, e, { payerId: B, confirmedJpy: 7100 })
    e = await put(cookie, e, { shares: { [A]: 60, [B]: 40 } })
    e = await put(cookie, e, { currency: 'JPY', amount: 7000, confirmedJpy: null })
    expect(e.version).toBe(9)
    expect(pushed).toHaveLength(4)
    expect(new Set(pushed.map((p) => p.payload.kind))).toEqual(new Set(['expense_updated']))
    // 版ごとに別イベント
    expect(new Set((await noteRows("kind = 'expense_updated'")).map((r) => r.event_key)).size).toBe(4)
  })

  it('削除は削除前の内容で通知し、url は一覧。再度の削除では通知しない', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    const e = (await create(cookie, { title: 'おみやげ' }, DEV_A)).json
    pushed = []
    expect((await call(cookie, 'DELETE', `/api/expenses/${e.id}`, undefined, DEV_A)).status).toBe(200)
    expect((await call(cookie, 'DELETE', `/api/expenses/${e.id}`, undefined, DEV_A)).status).toBe(200)
    expect(pushed).toHaveLength(1)
    expect(pushed[0].payload).toMatchObject({ title: 'たつひこがおみやげを削除しました', url: '/#/', kind: 'expense_deleted' })
    expect(pushed[0].payload.body).toContain('€32.00（¥5,600）｜あなたの負担 ¥2,800')
  })
})

describe('精算完了', () => {
  it('確定操作で未確定が正→0になったときだけ通知。0→0・取り消しでは出ない', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    // 未確定のカード払い（レートなし = 換算待ち）
    const e = (await create(cookie, { confirmedJpy: null }, DEV_A)).json
    pushed = []
    const confirm = (v: number, jpy: number | null) => call(cookie, 'PUT', `/api/expenses/${e.id}/confirm`, { confirmedJpy: jpy, expectedVersion: v }, DEV_A)
    expect((await confirm(1, 5600)).status).toBe(200)
    const done = pushed.filter((p) => p.payload.kind === 'settlement_complete')
    expect(done).toHaveLength(1)
    expect(done[0].endpoint).toBe(tok(DEV_B))
    expect(done[0].payload.title).toBe('未確定の支出がすべて確定しました')
    expect(done[0].payload.body).toContain('たつひこに支払う ¥2,800')
    expect(done[0].payload.url).toBe('/#/')
    expect(done[0].payload.body).not.toContain('送金')
    // 金額の訂正(0→0)、取り消し(0→正)では通知しない
    pushed = []
    expect((await confirm(2, 5800)).status).toBe(200)
    expect((await confirm(3, null)).status).toBe(200)
    expect(pushed).toHaveLength(0)
    // もう一度確定すると、新しい完了として 1 回通知
    expect((await confirm(4, 5600)).status).toBe(200)
    expect(pushed.filter((p) => p.payload.kind === 'settlement_complete')).toHaveLength(1)
  })

  it('未確定の支出を削除して 0 になっても完了通知は出ない。最初から未確定が無いときも出ない', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    const e = (await create(cookie, { confirmedJpy: null }, DEV_A)).json
    pushed = []
    await call(cookie, 'DELETE', `/api/expenses/${e.id}`, undefined, DEV_A)
    expect(pushed.map((p) => p.payload.kind)).toEqual(['expense_deleted'])
    await create(cookie, { currency: 'JPY', amount: 500, confirmedJpy: null }, DEV_A) // 未確定なし
    expect(pushed.some((p) => p.payload.kind === 'settlement_complete')).toBe(false)
  })

  it('両替の登録で現金の換算待ちが解消したとき通知する（支出が無い・既に 0 のときは出ない）', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    const xc = () => ({ id: crypto.randomUUID(), ownerId: A, date: '2026-12-20', jpyPaid: 16000, foreignAmount: 10000, currency: 'EUR' })
    const x1 = xc()
    expect((await call(cookie, 'POST', '/api/exchanges', x1, DEV_A)).status).toBe(201) // 支出なし
    expect(pushed).toHaveLength(0)
    await create(cookie, { method: 'cash', confirmedJpy: null, amount: 3200 }, DEV_A) // 両替済み: 最初から換算できる
    expect((await call(cookie, 'DELETE', `/api/exchanges/${x1.id}`, undefined, DEV_A)).status).toBe(200) // 換算待ちに戻る
    pushed = []
    expect((await call(cookie, 'POST', '/api/exchanges', xc(), DEV_A)).status).toBe(201)
    expect(pushed.filter((p) => p.payload.kind === 'settlement_complete')).toHaveLength(1)
    pushed = []
    expect((await call(cookie, 'POST', '/api/exchanges', xc(), DEV_A)).status).toBe(201) // 既に 0
    expect(pushed).toHaveLength(0)
  })
})

describe('送信の信頼性', () => {
  it('404/410 は購読を削除し、他の端末には送り続ける', async () => {
    const cookie = await login()
    await setupTwo(cookie, { notifySelf: true })
    behavior = (u) => (u === tok(DEV_B) ? 410 : 201)
    await create(cookie, {}, DEV_A)
    expect(calls[tok(DEV_B)]).toBe(1)
    expect(to(A)).toHaveLength(1)
    expect((await env.DB.prepare('SELECT endpoint FROM push_subscriptions').all<{ endpoint: string }>()).results.map((r) => r.endpoint)).toEqual([tok(DEV_A)])
    expect((await noteRows(`recipient_member_id = '${B}'`)).length).toBe(1) // 履歴は残る
  })

  it('5xx・429・通信失敗は最大 3 回までバックオフして再試行し、failure_count を増やす。登録は 201', async () => {
    const cookie = await login()
    const { epB } = await setupTwo(cookie)
    for (const b of [503, 429, 'throw'] as const) {
      calls = {}
      sleeps = []
      behavior = (u) => (u === epB ? b : 201)
      expect((await create(cookie, {}, DEV_A)).status).toBe(201)
      expect(calls[epB]).toBe(3)
      expect(sleeps).toHaveLength(2)
    }
    expect(await failureCount(epB)).toBe(3)
    // 2 回目で成功すれば止まり、failure_count は 0 に戻る
    let n = 0
    behavior = (u) => (u === epB && n++ < 1 ? 500 : 201)
    calls = {}
    await create(cookie, {}, DEV_A)
    expect(calls[epB]).toBe(2)
    expect(await failureCount(epB)).toBe(0)
  })

  it('再試行しても直らない 4xx（fail）は再試行せず failure_count を増やす', async () => {
    const cookie = await login()
    const { epB } = await setupTwo(cookie)
    behavior = (u) => (u === epB ? 403 : 201)
    await create(cookie, {}, DEV_A)
    expect(calls[epB]).toBe(1)
    expect(await failureCount(epB)).toBe(1)
  })

  it('許可外の endpoint が DB に入っていても送信しない（二重防御）', async () => {
    const cookie = await login()
    await register(cookie, DEV_B, B)
    await env.DB.prepare("INSERT INTO push_subscriptions (endpoint, device_id, p256dh, auth, created_at) VALUES ('https://evil.example.com/x', ?, 'a', 'b', 'x')").bind(DEV_B).run()
    expect((await create(cookie, {}, DEV_A)).status).toBe(201)
    expect(Object.keys(calls)).toHaveLength(0)
  })

  it('VAPID 未設定でも登録は成功し、履歴だけ残る', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    const res = await app.request(
      `${BASE}/api/expenses`,
      { method: 'POST', headers: { ...H, cookie, 'x-device-id': DEV_A }, body: JSON.stringify(expenseBody()) },
      { ...env, VAPID_PRIVATE_KEY: undefined },
    )
    expect(res.status).toBe(201)
    expect(pushed).toHaveLength(0)
    expect(await noteRows()).toHaveLength(1)
  })

  it('ログに購読 endpoint・鍵・本文・支出名を出さない', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    behavior = () => 'throw'
    const logs: string[] = []
    const orig = [console.log, console.error, console.warn, console.info]
    console.log = console.error = console.warn = console.info = (...a: unknown[]) => void logs.push(a.map(String).join(' '))
    try {
      await create(cookie, { title: 'ひみつの支出名' }, DEV_A)
      await call(cookie, 'POST', '/api/push/test', { deviceId: DEV_B })
    } finally {
      ;[console.log, console.error, console.warn, console.info] = orig
    }
    const all = logs.join('\n')
    for (const s of ['secret-token', 'ひみつの支出名', env.VAPID_PRIVATE_KEY!, 'fcm.googleapis.com', '5,600']) expect(all).not.toContain(s)
  })
})

describe('通知履歴・既読', () => {
  it('履歴は受信者メンバー単位。端末の所有者 or memberId で取得し、未解決は 400', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    await create(cookie, { title: 'いち' }, DEV_A)
    await create(cookie, { title: 'に' }, DEV_A)
    await create(cookie, { title: 'さん', payerId: B }, DEV_B)
    const get = async (p: string, dev?: string) => (await (await call(cookie, 'GET', p, undefined, dev)).json()) as NotificationList
    const forB = await get('/api/notifications', DEV_B)
    expect(forB.memberId).toBe(B)
    expect(forB.items.map((i) => i.title)).toEqual(['たつひこがにを追加しました', 'たつひこがいちを追加しました'])
    expect(forB.unread).toBe(2)
    const forA = await get('/api/notifications', DEV_A)
    expect(forA.items.map((i) => i.title)).toEqual(['ちかがさんを追加しました'])
    // viewer を切り替えて memberId を指定すると、そのメンバーの履歴
    expect((await get(`/api/notifications?memberId=${A}`, DEV_B)).memberId).toBe(A)
    expect((await call(cookie, 'GET', '/api/notifications')).status).toBe(400)
    expect((await call(cookie, 'GET', `/api/notifications?memberId=${crypto.randomUUID()}`)).status).toBe(400)
    expect(forB.items[0]).toMatchObject({ kind: 'expense_added', readAt: null, actorMemberId: A })
    expect(forB.items[0].url).toMatch(/^\/#\/expense\//)
    expect(forB.items[0].reactionText).toBeTruthy()
    expect(forB.items[0].kotEffectId).toBeTruthy()
  })

  it('ページング: limit と cursor で新しい順に重複なく取れる', async () => {
    const cookie = await login()
    await register(cookie, DEV_B, B)
    for (let i = 0; i < 5; i++) await create(cookie, { title: `n${i}` }, DEV_A)
    const seen: string[] = []
    let cursor = ''
    for (let guard = 0; guard < 10; guard++) {
      const r = (await (await call(cookie, 'GET', `/api/notifications?limit=2${cursor}`, undefined, DEV_B)).json()) as NotificationList
      seen.push(...r.items.map((i) => i.title))
      expect(r.unread).toBe(5)
      if (!r.nextCursor) break
      cursor = `&cursor=${encodeURIComponent(r.nextCursor)}`
    }
    expect(seen).toHaveLength(5)
    expect(new Set(seen).size).toBe(5)
    expect(seen[0]).toContain('n4')
  })

  it('既読はメンバー単位（同じ人の端末で共有）。ids / all、相手の分は変わらない', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    await register(cookie, DEV_A2, B) // B の 2 台目
    for (let i = 0; i < 3; i++) await create(cookie, {}, DEV_A)
    await create(cookie, { payerId: B }, DEV_B) // A 宛 1 件
    const list = (await (await call(cookie, 'GET', '/api/notifications', undefined, DEV_B)).json()) as NotificationList
    expect(list.unread).toBe(3)
    const r1 = await call(cookie, 'POST', '/api/notifications/read', { ids: [list.items[0].id] }, DEV_B)
    expect(((await r1.json()) as { unread: number }).unread).toBe(2)
    // 同じ人の別端末から見ても既読
    expect(((await (await call(cookie, 'GET', '/api/notifications', undefined, DEV_A2)).json()) as NotificationList).unread).toBe(2)
    // 他のメンバーの通知 ID を指定しても既読にならない
    const aList = (await (await call(cookie, 'GET', '/api/notifications', undefined, DEV_A)).json()) as NotificationList
    await call(cookie, 'POST', '/api/notifications/read', { ids: [aList.items[0].id] }, DEV_B)
    expect(((await (await call(cookie, 'GET', '/api/notifications', undefined, DEV_A)).json()) as NotificationList).unread).toBe(1)
    const r2 = await call(cookie, 'POST', '/api/notifications/read', { all: true }, DEV_B)
    expect(((await r2.json()) as { unread: number }).unread).toBe(0)
    expect(((await (await call(cookie, 'GET', '/api/notifications', undefined, DEV_A)).json()) as NotificationList).unread).toBe(1)
    expect((await call(cookie, 'POST', '/api/notifications/read', {}, DEV_B)).status).toBe(400)
    expect((await call(cookie, 'POST', '/api/notifications/read', { all: true })).status).toBe(400) // 端末も memberId も無い
  })

  it('push の unread は受信者の未読件数', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    await create(cookie, {}, DEV_A)
    await create(cookie, {}, DEV_A)
    expect(to(B).map((p) => p.payload.unread)).toEqual([1, 2])
  })
})

describe('既存の登録を壊さない', () => {
  it('通知が全部失敗しても POST /api/expenses は 201 で kot も返す', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    behavior = () => 'throw'
    const { status, json } = await create(cookie, {}, DEV_A)
    expect(status).toBe(201)
    expect(json.kot?.message?.id).toBeTruthy()
  })

  it('抽選の再送ではひとことも同じ（再抽選しない）', async () => {
    const cookie = await login()
    const body = expenseBody()
    const a = (await (await call(cookie, 'POST', '/api/expenses', body)).json()) as Created
    const b = (await (await call(cookie, 'POST', '/api/expenses', body)).json()) as Created
    expect(b.kot?.message).toEqual(a.kot?.message)
    const row = await env.DB.prepare('SELECT area_id FROM kot_draws WHERE expense_id = ?').bind(body.id).first<{ area_id: string | null }>()
    expect(row!.area_id).toBeNull()
  })

  it('エリア付きで登録すると kot_draws.area_id に出会った場所が残る', async () => {
    const cookie = await login()
    const vienna = '00000000-0000-4000-8000-0000000c0101'
    const { body } = await create(cookie, { areaId: vienna })
    const row = await env.DB.prepare('SELECT area_id FROM kot_draws WHERE expense_id = ?').bind(body.id).first<{ area_id: string | null }>()
    expect(row!.area_id).toBe(vienna)
  })
})

describe('マイグレーション 0004 → 0005', () => {
  it('既存データ・精算結果は不変。旅行の期間は空の行にだけ入る。過去分の通知は作られない', async () => {
    const mf2 = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("ok") } }', d1Databases: { DB: 'mig-db' } })
    try {
      const db = await mf2.getD1Database('DB')
      for (const f of FILES.slice(0, 4)) await applyMigration(db, f)
      const T = '00000000-0000-4000-8000-000000000001'
      const now = '2026-12-21T10:00:00.000Z'
      await db.batch([
        db.prepare("INSERT INTO expenses (id, trip_id, payer_id, date, title, method, currency, amount, confirmed_jpy, shares, version, created_at, updated_at) VALUES ('e1', ?, ?, '2026-12-21', 'ランチ', 'card', 'EUR', 3200, 5600, ?, 3, ?, ?)").bind(T, A, JSON.stringify({ [A]: 60, [B]: 40 }), now, now),
        db.prepare("INSERT INTO expenses (id, trip_id, payer_id, date, title, method, currency, amount, confirmed_jpy, shares, version, created_at, updated_at) VALUES ('e2', ?, ?, '2026-12-21', '電車', 'cash', 'CZK', 5000, NULL, ?, 1, ?, ?)").bind(T, B, JSON.stringify({ [A]: 50, [B]: 50 }), now, now),
        db.prepare("INSERT INTO currency_exchanges (id, trip_id, owner_id, date, jpy_paid, foreign_amount, currency, memo, version, created_at, updated_at) VALUES ('x1', ?, ?, '2026-12-20', 3000, 2000, 'CZK', '', 1, ?, ?)").bind(T, B, now, now),
        db.prepare("INSERT INTO exchange_rate_settings (trip_id, currency, rate_micro) VALUES (?, 'EUR', 175000000)").bind(T),
        db.prepare("INSERT INTO kot_draws (expense_id, effect_id, created_at) VALUES ('e1', 'dash', ?)").bind(now),
      ])
      const dump = async () => ({
        expenses: (await db.prepare('SELECT * FROM expenses ORDER BY id').all()).results,
        exchanges: (await db.prepare('SELECT * FROM currency_exchanges ORDER BY id').all()).results,
        rates: (await db.prepare('SELECT * FROM exchange_rate_settings').all()).results,
        members: (await db.prepare('SELECT * FROM members ORDER BY id').all()).results,
        areas: (await db.prepare('SELECT * FROM areas ORDER BY id').all()).results,
        draws: (await db.prepare('SELECT seq, expense_id, effect_id, created_at FROM kot_draws').all()).results,
        trip: (await db.prepare('SELECT id, name FROM trips').all()).results,
      })
      const before = await dump()
      const summaryOf = async (): Promise<unknown> => {
        const rows = (await db.prepare('SELECT * FROM expenses ORDER BY id').all<Record<string, unknown>>()).results
        const st = {
          expenses: rows.map((r) => ({ id: r.id, payerId: r.payer_id, method: r.method, currency: r.currency, amount: r.amount, confirmedJpy: r.confirmed_jpy, shares: JSON.parse(r.shares as string), walletId: null })),
          exchanges: (await db.prepare('SELECT * FROM currency_exchanges').all<Record<string, unknown>>()).results.map((r) => ({ ownerId: r.owner_id, currency: r.currency, sourceWalletId: null, jpyPaid: r.jpy_paid, foreignAmount: r.foreign_amount })),
          rates: (await db.prepare('SELECT * FROM exchange_rate_settings').all<Record<string, unknown>>()).results.map((r) => ({ currency: r.currency, rateMicro: r.rate_micro })),
          members: [{ id: A, name: 'a', sortOrder: 0 }, { id: B, name: 'b', sortOrder: 1 }],
        }
        const s = summarize(st as unknown as AppState)
        return { firm: s.firm, prov: s.withProvisional, counts: s.counts }
      }
      const sumBefore = await summaryOf()
      await applyMigration(db, '0005_push.sql')
      expect(await dump()).toEqual(before)
      expect(await summaryOf()).toEqual(sumBefore)
      const trip = await db.prepare('SELECT start_date, end_date, timezone FROM trips').first<Record<string, string>>()
      expect(trip).toEqual({ start_date: '2026-12-20', end_date: '2026-12-29', timezone: 'Europe/Berlin' })
      expect((await db.prepare('SELECT COUNT(*) AS n FROM notifications').first<{ n: number }>())!.n).toBe(0)
      // 既存の抽選のひとことは未設定のまま
      expect(await db.prepare('SELECT message_id, area_id FROM kot_draws').first<Record<string, unknown>>()).toEqual({ message_id: null, area_id: null })
      // アプリ経由でも同じ精算
      const env2 = { ...env, DB: db as unknown as D1Database }
      const login2 = await app.request(`${BASE}/api/login`, { method: 'POST', headers: H, body: JSON.stringify({ passcode: PASS }) }, env2)
      const cookie = (login2.headers.get('set-cookie') ?? '').split(';')[0]
      const st = (await (await app.request(`${BASE}/api/state`, { headers: { ...H, cookie } }, env2)).json()) as AppState
      expect(st.expenses).toHaveLength(2)
      const s = summarize(st)
      expect({ firm: s.firm, prov: s.withProvisional, counts: s.counts }).toEqual(sumBefore)
      expect(st.trip).toMatchObject({ startDate: '2026-12-20', endDate: '2026-12-29', timezone: 'Europe/Berlin' })
    } finally {
      await mf2.dispose()
    }
  })
})

describe('ログアウトと通知の購読', () => {
  it('有効なセッションでログアウトすると、その端末の購読だけが消える', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    const subs = async () => ((await env.DB.prepare('SELECT device_id AS d FROM push_subscriptions').all()).results as { d: string }[]).map((r) => r.d).sort()
    expect(await subs()).toEqual([DEV_A, DEV_B].sort())
    const res = await app.request(`${BASE}/api/logout`, { method: 'POST', headers: { ...H, cookie, 'x-device-id': DEV_A } }, env)
    expect(res.status).toBe(200)
    expect(await subs()).toEqual([DEV_B])
  })

  it('未認証のログアウト呼び出しでは、他人の購読を消せない', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    const res = await app.request(`${BASE}/api/logout`, { method: 'POST', headers: { ...H, 'x-device-id': DEV_A } }, env)
    expect(res.status).toBe(200)
    const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first<{ n: number }>())?.n
    expect(n).toBe(2)
  })

  it('ログアウト後は購読が無いので、その端末には通知が送られない', async () => {
    const cookie = await login()
    await setupTwo(cookie)
    await app.request(`${BASE}/api/logout`, { method: 'POST', headers: { ...H, cookie, 'x-device-id': DEV_B } }, env)
    pushed = []
    const res = await call(cookie, 'POST', '/api/expenses', expenseBody(), DEV_A)
    expect(res.status).toBe(201)
    await new Promise((r) => setTimeout(r, 50))
    expect(pushed).toHaveLength(0)
  })
})
