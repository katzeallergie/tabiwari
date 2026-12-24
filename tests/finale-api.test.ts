import { readFileSync } from 'node:fs'
import path from 'node:path'
import { drizzle } from 'drizzle-orm/d1'
import { Miniflare } from 'miniflare'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { KOT_EFFECTS, type KotCollection } from '../src/shared/kot'
import { kotNeeded, milestoneText, type MilestoneList } from '../src/shared/milestones'
import type { NotificationList } from '../src/shared/push'
import type { AppState, CreatedExpense } from '../src/shared/types'
import { createApp, type Env } from '../src/worker/app'
import { backfillKot } from '../src/worker/kotBackfill'
import { b64urlEncode } from '../src/worker/webpush'
import { decryptForTest, makeUserAgent, makeVapid, type TestUserAgent } from './helpers/push'

const A = '00000000-0000-4000-8000-0000000000a1'
const B = '00000000-0000-4000-8000-0000000000a2'
const CAT = '00000000-0000-4000-8000-0000000ca001'
const DEV_A = '11111111-1111-4111-8111-1111111111a1'
const DEV_B = '11111111-1111-4111-8111-1111111111b1'
const TRIP = '00000000-0000-4000-8000-000000000001'
const PASS = 'test-passcode-for-vitest-0123456789'
const SECRET = 'test-session-secret-for-vitest-0123456789abcdef'
const FILES = ['0001_init.sql', '0002_wallets.sql', '0003_kot_draws.sql', '0004_classification.sql', '0005_push.sql', '0006_finale.sql']
const BASE = 'https://tabiwari.example.com'
const H = { 'content-type': 'application/json', 'x-requested-with': 'tabiwari' }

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

let mf: Miniflare
let env: Env
let rngImpl: () => number = Math.random
let fetchCalls = 0
const uas = new Map<string, TestUserAgent>()
const pushedKinds: string[] = []
const mockFetch = (async (url: string, init: RequestInit) => {
  fetchCalls += 1
  const ua = uas.get(url)
  if (ua) pushedKinds.push((JSON.parse(await decryptForTest(init.body as Uint8Array, ua)) as { kind: string }).kind)
  return new Response(null, { status: 201 })
}) as unknown as typeof fetch
const app = createApp({ rng: () => rngImpl(), push: { fetchImpl: mockFetch, sleep: async () => undefined, now: () => new Date('2026-12-21T12:00:00Z'), reactionRng: () => 0.3 } })

beforeAll(async () => {
  mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("ok") } }', d1Databases: { DB: 'finale-test-db' } })
  const db = await mf.getD1Database('DB')
  for (const f of FILES) await applyMigration(db, f)
  await db
    .prepare("INSERT INTO categories (id, trip_id, name, emoji, color, sort_order, created_at) SELECT ?, id, '食事', NULL, '#0f5a4b', 0, '2026-01-01T00:00:00.000Z' FROM trips LIMIT 1")
    .bind(CAT)
    .run()
  const v = await makeVapid()
  env = { DB: db as unknown as D1Database, PASSCODE: PASS, SESSION_SECRET: SECRET, VAPID_PUBLIC_KEY: v.publicKey, VAPID_PRIVATE_KEY: v.privateKey, VAPID_SUBJECT: v.subject }
})
afterAll(async () => {
  await mf?.dispose()
})
beforeEach(async () => {
  await env.DB.batch(
    ['expenses', 'kot_draws', 'kot_seen', 'milestones', 'notifications', 'push_devices', 'push_subscriptions', 'expense_tags', 'currency_exchanges', 'exchange_rate_settings'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
  )
  await env.DB.prepare('DELETE FROM trips WHERE id <> ?').bind(TRIP).run()
  rngImpl = Math.random
  fetchCalls = 0
  pushedKinds.length = 0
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
async function registerDevice(cookie: string, deviceId: string, owner: string, subscribe = false) {
  expect((await call(cookie, 'PUT', '/api/push/device', { deviceId, ownerMemberId: owner })).status).toBe(200)
  if (!subscribe) return
  const ua = await makeUserAgent()
  const endpoint = `https://fcm.googleapis.com/fcm/send/${deviceId}-tok`
  uas.set(endpoint, ua)
  const res = await call(cookie, 'POST', '/api/push/subscribe', {
    deviceId,
    subscription: { endpoint, keys: { p256dh: b64urlEncode(ua.publicRaw), auth: b64urlEncode(ua.auth) } },
  })
  expect(res.status).toBe(200)
}

async function areas(): Promise<{ city1: string; city2: string; common: string; city1Name: string }> {
  const rows = (await env.DB.prepare('SELECT id, kind, name FROM areas ORDER BY sort_order, id').all<{ id: string; kind: string; name: string }>()).results
  const cities = rows.filter((r) => r.kind === 'city')
  const common = rows.find((r) => r.kind === 'common')!
  return { city1: cities[0].id, city2: cities[1].id, common: common.id, city1Name: cities[0].name }
}

interface Seed {
  id: string
  date: string
  createdAt: string
  areaId?: string | null
  trip?: string
  method?: string
  title?: string
}
async function seedExpense(s: Seed) {
  await env.DB
    .prepare(
      "INSERT INTO expenses (id, trip_id, payer_id, date, title, method, wallet_id, currency, amount, confirmed_jpy, shares, area_id, category_id, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, NULL, 'EUR', 1000, NULL, ?, ?, ?, 1, ?, ?)",
    )
    .bind(s.id, s.trip ?? TRIP, A, s.date, s.title ?? 'ランチ', s.method ?? 'cash', JSON.stringify({ [A]: 50, [B]: 50 }), s.areaId ?? null, CAT, s.createdAt, s.createdAt)
    .run()
}
const day = (i: number) => `2026-01-${String(10 + i).padStart(2, '0')}`
async function seedMany(n: number, areaId: string | null = null) {
  for (let i = 0; i < n; i++) await seedExpense({ id: `seed-${String(i).padStart(3, '0')}`, date: day(i), createdAt: `${day(i)}T10:00:00.000Z`, areaId })
}
const drawsAll = async () => (await env.DB.prepare('SELECT * FROM kot_draws ORDER BY seq').all<Record<string, unknown>>()).results
const count = async (table: string, where = '1=1') => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).first<{ n: number }>())?.n ?? 0

const expenseBody = (over: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(),
  payerId: A,
  date: '2026-12-21',
  title: 'ランチ',
  method: 'cash',
  currency: 'EUR',
  amount: 2350,
  confirmedJpy: null,
  shares: { [A]: 50, [B]: 50 },
  categoryId: CAT,
  ...over,
})
async function create(cookie: string, over: Record<string, unknown> = {}, device?: string) {
  const res = await call(cookie, 'POST', '/api/expenses', expenseBody(over), device)
  expect(res.status).toBe(201)
  return (await res.json()) as CreatedExpense
}
const keys = (e: CreatedExpense) => (e.milestones ?? []).map((m) => m.key)

describe('登録者の記録', () => {
  it('登録済み端末なら所有者が createdBy に入り、未登録端末・ヘッダ無しは null。既存の行も null', async () => {
    const cookie = await login()
    await seedExpense({ id: 'old-1', date: day(0), createdAt: `${day(0)}T10:00:00.000Z` })
    await registerDevice(cookie, DEV_B, B)
    const byB = await create(cookie, {}, DEV_B)
    const noHeader = await create(cookie)
    const unknown = await create(cookie, {}, '22222222-2222-4222-8222-222222222222')
    expect(byB.createdBy).toBe(B)
    expect(noHeader.createdBy).toBeNull()
    expect(unknown.createdBy).toBeNull()
    const st = (await (await call(cookie, 'GET', '/api/state')).json()) as AppState
    expect(Object.fromEntries(st.expenses.map((e) => [e.id, e.createdBy]))).toMatchObject({ 'old-1': null, [byB.id]: B, [noHeader.id]: null })
    // 再送しても登録者は変わらない
    const again = await call(cookie, 'POST', '/api/expenses', { ...expenseBody(), id: byB.id }, DEV_A)
    expect(((await again.json()) as CreatedExpense).createdBy).toBe(B)
  })
})

describe('既存支出へのコット割り当て（バックフィル）', () => {
  it('抽選済みを変えず、支出の日時で割り当て、通知・push を作らず、冪等', async () => {
    const cookie = await login()
    await registerDevice(cookie, DEV_A, A, true)
    await registerDevice(cookie, DEV_B, B, true)
    const { city1 } = await areas()
    await seedMany(8, city1)
    // 日付の途中の 1 件はすでに抽選済み（本番の既存の図鑑に当たる）
    await env.DB.prepare("INSERT INTO kot_draws (expense_id, effect_id, created_at, message_id, area_id) VALUES ('seed-003', 'legend', '2026-01-13T10:00:01.000Z', NULL, NULL)").run()
    const before = (await drawsAll())[0]
    rngImpl = () => 0 // 常に Normal の先頭候補。直近 3 件除外が効かなければ同じ演出が続く

    const r1 = await call(cookie, 'POST', '/api/kot/backfill')
    expect(await r1.json()).toMatchObject({ assigned: 7 })
    const after = await drawsAll()
    expect(after).toHaveLength(8)
    expect(after[0]).toEqual(before) // 既存の行は変わらない
    const filled = after.slice(1)
    for (const d of filled) {
      expect(d.backfilled).toBe(1)
      expect(d.area_id).toBe(city1)
      const e = await env.DB.prepare('SELECT created_at FROM expenses WHERE id = ?').bind(d.expense_id).first<{ created_at: string }>()
      expect(d.created_at).toBe(e!.created_at)
      expect(typeof d.message_id).toBe('string')
    }
    // 日付の古い順に割り当てられる（seq の順 = 日付順）
    expect(filled.map((d) => d.expense_id)).toEqual(['seed-000', 'seed-001', 'seed-002', 'seed-004', 'seed-005', 'seed-006', 'seed-007'])
    // 直近 3 件（抽選済みの legend を含む）と同じ演出は出ない
    const seqIds = [...filled.slice(0, 3).map((d) => d.effect_id as string), 'legend', ...filled.slice(3).map((d) => d.effect_id as string)]
    seqIds.forEach((id, i) => expect(seqIds.slice(Math.max(0, i - 3), i)).not.toContain(id))
    // ひとことは直近 10 件で重複しない
    const msgs = after.map((d) => d.message_id as string | null).filter((m): m is string => !!m)
    expect(new Set(msgs).size).toBe(msgs.length)

    // 通知・push は一切無い
    expect(await count('notifications')).toBe(0)
    expect(fetchCalls).toBe(0)

    // 2 回目: 同じ結果・何も変わらない
    const r2 = await call(cookie, 'POST', '/api/kot/backfill')
    expect(await r2.json()).toMatchObject({ assigned: 0 })
    expect(await drawsAll()).toEqual(after)
    expect(await count('notifications')).toBe(0)
    expect(fetchCalls).toBe(0)
  })

  it('他の旅行の支出・図鑑には触らない', async () => {
    await env.DB.prepare("INSERT INTO trips (id, name) VALUES ('other-trip', '別の旅')").run()
    await seedExpense({ id: 'mine-1', date: day(0), createdAt: `${day(0)}T10:00:00.000Z` })
    await seedExpense({ id: 'theirs-1', date: day(0), createdAt: `${day(0)}T10:00:00.000Z`, trip: 'other-trip' })
    expect(await backfillKot(drizzle(env.DB), TRIP, () => 0)).toEqual({ assigned: 1 })
    expect(await count('kot_draws', "expense_id = 'theirs-1'")).toBe(0)
    expect(await count('kot_draws', "expense_id = 'mine-1'")).toBe(1)
  })

  it('created_at は支出の日時のまま保存される（現地時間は支出の createdAt から決める）', async () => {
    await seedExpense({ id: 'xmas-1', date: '2026-12-25', createdAt: '2026-12-25T11:00:00.000Z', method: 'card' })
    await backfillKot(drizzle(env.DB), TRIP, () => 0.99)
    const d = (await drawsAll())[0]
    expect(d.created_at).toBe('2026-12-25T11:00:00.000Z')
    expect(d.effect_id).toBe('legend')
  })

  it('認証が必要', async () => {
    expect((await app.request(`${BASE}/api/kot/backfill`, { method: 'POST', headers: H }, env)).status).toBe(401)
    expect((await app.request(`${BASE}/api/milestones`, { headers: H }, env)).status).toBe(401)
    expect((await app.request(`${BASE}/api/kot/seen`, { method: 'POST', headers: H, body: '{}' }, env)).status).toBe(401)
  })
})

describe('図鑑データ', () => {
  it('firstAt / 最初の都市（名前・国旗）/ count を返す', async () => {
    const cookie = await login()
    const { city1, city2 } = await areas()
    await env.DB.batch([
      env.DB.prepare("INSERT INTO kot_draws (expense_id, effect_id, created_at, area_id) VALUES ('e1', 'dash', '2026-12-21T09:00:00.000Z', ?)").bind(city1),
      env.DB.prepare("INSERT INTO kot_draws (expense_id, effect_id, created_at, area_id) VALUES ('e2', 'dash', '2026-12-22T09:00:00.000Z', ?)").bind(city2),
      env.DB.prepare("INSERT INTO kot_draws (expense_id, effect_id, created_at, area_id) VALUES ('e3', 'nap', '2026-12-22T10:00:00.000Z', NULL)"),
    ])
    const kot = (await (await call(cookie, 'GET', `/api/kot?memberId=${A}`)).json()) as KotCollection
    const dash = kot.found.find((f) => f.effectId === 'dash')!
    expect(dash).toMatchObject({ count: 2, firstAt: '2026-12-21T09:00:00.000Z', firstAreaId: city1 })
    const row = await env.DB.prepare('SELECT a.name, COALESCE(a.flag, p.flag) AS flag FROM areas a LEFT JOIN areas p ON p.id = a.parent_id WHERE a.id = ?').bind(city1).first<{ name: string; flag: string | null }>()
    expect(dash.firstAreaName).toBe(row!.name)
    expect(dash.firstAreaFlag).toBe(row!.flag)
    expect(row!.flag).toBeTruthy()
    expect(kot.found.find((f) => f.effectId === 'nap')).toMatchObject({ count: 1, firstAreaId: null, firstAreaName: null, firstAreaFlag: null })
  })

  it('NEW はメンバー単位。バックフィル由来だけの発見は NEW にしない。/api/kot/seen で確認済みになる', async () => {
    const cookie = await login()
    await registerDevice(cookie, DEV_A, A)
    await registerDevice(cookie, DEV_B, B)
    rngImpl = () => 0
    await create(cookie, {}, DEV_A) // 通常の抽選で 1 件（dash）
    await seedMany(5)
    await call(cookie, 'POST', '/api/kot/backfill') // バックフィルで増えた分
    const get = async (device: string) => ((await (await call(cookie, 'GET', '/api/kot', undefined, device)).json()) as KotCollection).found
    expect((await drawsAll()).filter((d) => d.backfilled !== 1).map((d) => d.effect_id)).toEqual(['dash'])
    expect((await get(DEV_A)).length).toBeGreaterThan(1)
    expect((await get(DEV_A)).filter((f) => f.firstSeen).map((f) => f.effectId)).toEqual(['dash'])
    expect((await get(DEV_B)).filter((f) => f.firstSeen).map((f) => f.effectId)).toEqual(['dash'])
    // A が確認しても B の NEW は残る
    const seen = await call(cookie, 'POST', '/api/kot/seen', { effectIds: ['dash', 'not-an-effect'] }, DEV_A)
    expect(await seen.json()).toMatchObject({ ok: true, memberId: A, marked: 1 })
    expect((await get(DEV_A)).some((f) => f.firstSeen)).toBe(false)
    expect((await get(DEV_B)).filter((f) => f.firstSeen).map((f) => f.effectId)).toEqual(['dash'])
    // memberId 指定でも確認できる。2 回呼んでも壊れない
    for (let i = 0; i < 2; i++) expect((await call(cookie, 'POST', '/api/kot/seen', { effectIds: ['dash'], memberId: B })).status).toBe(200)
    expect((await get(DEV_B)).some((f) => f.firstSeen)).toBe(false)
    expect(await count('kot_seen')).toBe(2)
    // 端末が特定できない（x-device-id も memberId も無い）なら 400、GET は NEW 無し
    expect((await call(cookie, 'POST', '/api/kot/seen', { effectIds: ['dash'] })).status).toBe(400)
    expect(((await (await call(cookie, 'GET', '/api/kot')).json()) as KotCollection).found.some((f) => f.firstSeen)).toBe(false)
  })
})

describe('マイルストーン', () => {
  it('最初の支出・新しい都市（都市のみ）・件数の節目は、到達した瞬間だけ。通知は履歴のみで push しない', async () => {
    const cookie = await login()
    await registerDevice(cookie, DEV_A, A, true)
    await registerDevice(cookie, DEV_B, B, true)
    const { city1, city2, common, city1Name } = await areas()
    rngImpl = () => 0.99
    const first = await create(cookie, { areaId: city1 }, DEV_A)
    expect(keys(first)).toEqual(['first_expense', `new_area:${city1}`])
    expect(first.milestones![1].text).toContain(city1Name)
    // 同じ都市・共通・未分類は新しい都市ではない
    expect(keys(await create(cookie, { areaId: city1 }, DEV_A))).toEqual([])
    expect(keys(await create(cookie, { areaId: common }, DEV_A))).toEqual([])
    expect(keys(await create(cookie, { areaId: null }, DEV_A))).toEqual([])
    expect(keys(await create(cookie, { areaId: city2 }, DEV_A))).toEqual([`new_area:${city2}`])
    // ここまで 5 件。10 件目で count:10 だけ
    for (let i = 0; i < 4; i++) expect(keys(await create(cookie, {}, DEV_A))).toEqual([])
    const tenth = await create(cookie, {}, DEV_A)
    expect(keys(tenth)).toEqual(['count:10'])
    expect(tenth.milestones![0].text).toBe(milestoneText('count:10'))
    expect(keys(await create(cookie, {}, DEV_A))).toEqual([])

    const want = ['count:10', 'first_expense', `new_area:${city1}`, `new_area:${city2}`].sort()
    const list = (await (await call(cookie, 'GET', '/api/milestones')).json()) as MilestoneList
    expect(list.milestones.map((m) => m.key).sort()).toEqual(want)
    expect(await count('milestones', "key = 'count:10'")).toBe(1)

    // 通知履歴: メンバー全員に milestone が 1 件ずつ（重複なし）。push は支出追加の分だけ
    for (const m of [A, B]) expect(await count('notifications', `kind = 'milestone' AND recipient_member_id = '${m}'`)).toBe(4)
    expect(pushedKinds.length).toBeGreaterThan(0)
    expect(pushedKinds.every((k) => k === 'expense_added')).toBe(true)
    const notes = (await (await call(cookie, 'GET', '/api/notifications?limit=100', undefined, DEV_B)).json()) as NotificationList
    const ms = notes.items.filter((i) => i.kind === 'milestone')
    expect(ms.map((i) => i.milestoneKey).sort()).toEqual(want)
    expect(ms.find((i) => i.milestoneKey === 'count:10')).toMatchObject({ title: milestoneText('count:10'), readAt: null, body: '', url: '/#/' })
  })

  it('既存データ分: すでに超えている節目は過去の日時で静かに記録され、演出・通知は出ない', async () => {
    const cookie = await login()
    const { city1 } = await areas()
    await seedMany(12, city1)
    const r = await create(cookie)
    expect(keys(r)).toEqual([])
    const list = (await (await call(cookie, 'GET', '/api/milestones')).json()) as MilestoneList
    const by = Object.fromEntries(list.milestones.map((m) => [m.key, m]))
    expect(by['first_expense'].achievedAt).toBe(`${day(0)}T10:00:00.000Z`)
    expect(by['count:10'].achievedAt).toBe(`${day(9)}T10:00:00.000Z`)
    expect(by[`new_area:${city1}`].achievedAt).toBe(`${day(0)}T10:00:00.000Z`)
    expect(await count('notifications', "kind = 'milestone'")).toBe(0)
  })

  it('バックフィルで過去の節目も記録するが通知は作らない。そのあとの 10 件目の瞬間だけ演出が出る', async () => {
    const cookie = await login()
    await seedMany(9)
    rngImpl = () => 0.99
    const bf = (await (await call(cookie, 'POST', '/api/kot/backfill')).json()) as { assigned: number }
    expect(bf.assigned).toBe(9)
    expect(await count('milestones', "key = 'first_expense'")).toBe(1)
    expect(await count('milestones', "key = 'count:10'")).toBe(0)
    expect(await count('notifications')).toBe(0)
    expect(keys(await create(cookie))).toEqual(['count:10'])
  })

  it('図鑑の解放率は閾値に初めて到達した瞬間だけ（バックフィル分は静か）', async () => {
    const cookie = await login()
    const need = kotNeeded(KOT_EFFECTS.length, 25)
    const seeded = KOT_EFFECTS.filter((e) => e.id !== 'dash' && !e.when).slice(0, need - 1)
    for (const [i, e] of seeded.entries()) {
      await env.DB.prepare('INSERT INTO kot_draws (expense_id, effect_id, created_at) VALUES (?, ?, ?)').bind(`d${i}`, e.id, `2026-01-0${(i % 9) + 1}T00:00:00.000Z`).run()
    }
    rngImpl = () => 0.1 // Normal の先頭 = dash（直近 3 件に含まれない）
    const r = await create(cookie)
    expect(r.kot).toMatchObject({ effectId: 'dash', firstTime: true })
    expect(keys(r)).toContain('kot:25')
    expect(keys(r)).not.toContain('kot:50')
    expect(keys(await create(cookie))).not.toContain('kot:25')
    expect(await count('milestones', "key = 'kot:25'")).toBe(1)

    // バックフィルで図鑑が埋まって閾値を越えても、通知は出ない
    await env.DB.batch(['kot_draws', 'milestones', 'notifications', 'expenses'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)))
    await seedMany(need + 12)
    let n = 0
    rngImpl = () => ((n++ * 7) % 100) / 100
    await call(cookie, 'POST', '/api/kot/backfill')
    expect(await count('notifications')).toBe(0)
    expect(await count('milestones', "key LIKE 'kot:%'")).toBeGreaterThan(0)
  })

  it('精算完了のマイルストーンは初回だけ。既存の精算完了通知（push）は維持される', async () => {
    const cookie = await login()
    await registerDevice(cookie, DEV_A, A, true)
    await registerDevice(cookie, DEV_B, B, true)
    const e = await create(cookie, { method: 'card', amount: 3200, confirmedJpy: null }, DEV_A)
    expect(e.version).toBe(1)
    const ok = await call(cookie, 'PUT', `/api/expenses/${e.id}/confirm`, { confirmedJpy: 5600, expectedVersion: 1 }, DEV_A)
    expect(ok.status).toBe(200)
    expect(await count('milestones', "key = 'settlement_complete'")).toBe(1)
    expect(pushedKinds).toContain('settlement_complete')
    // 取り消して再確定しても重複しない
    expect((await call(cookie, 'PUT', `/api/expenses/${e.id}/confirm`, { confirmedJpy: null, expectedVersion: 2 }, DEV_A)).status).toBe(200)
    expect((await call(cookie, 'PUT', `/api/expenses/${e.id}/confirm`, { confirmedJpy: 5700, expectedVersion: 3 }, DEV_A)).status).toBe(200)
    expect(await count('milestones', "key = 'settlement_complete'")).toBe(1)
    const list = (await (await call(cookie, 'GET', '/api/milestones')).json()) as MilestoneList
    expect(list.milestones.find((m) => m.key === 'settlement_complete')?.text).toBe(milestoneText('settlement_complete'))
  })
})

describe('マイグレーション 0006', () => {
  it('0005 の状態に 0006 を適用しても、既存の支出・精算・図鑑・通知は変わらない', async () => {
    const mf2 = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("ok") } }', d1Databases: { DB: 'mig6-db' } })
    try {
      const db = await mf2.getD1Database('DB')
      for (const f of FILES.slice(0, 5)) await applyMigration(db as unknown as Db, f)
      const sh = JSON.stringify({ [A]: 50, [B]: 50 })
      const insExp = (id: string, payer: string, date: string, method: string, amount: number, conf: number | null, ver: number, createdAt: string, updatedAt: string) =>
        db
          .prepare("INSERT INTO expenses (id, trip_id, payer_id, date, title, method, currency, amount, confirmed_jpy, shares, version, created_at, updated_at) VALUES (?, ?, ?, ?, 't', ?, 'EUR', ?, ?, ?, ?, ?, ?)")
          .bind(id, TRIP, payer, date, method, amount, conf, sh, ver, createdAt, updatedAt)
      const insNote = (id: string, recipient: string, kind: string, key: string, readAt: string | null) =>
        db
          .prepare("INSERT INTO notifications (id, trip_id, recipient_member_id, actor_member_id, kind, expense_id, event_key, title, amount_line, body, reaction_id, created_at, read_at) VALUES (?, ?, ?, NULL, ?, 'x1', ?, 't', 'al', 'b', 'r', '2026-12-21T10:00:01.000Z', ?)")
          .bind(id, TRIP, recipient, kind, key, readAt)
      await db.batch([
        insExp('x1', A, '2026-12-21', 'card', 3200, 5600, 1, '2026-12-21T10:00:00.000Z', '2026-12-21T10:00:00.000Z'),
        insExp('x2', B, '2026-12-22', 'cash', 1000, null, 3, '2026-12-22T10:00:00.000Z', '2026-12-22T11:00:00.000Z'),
        db.prepare("INSERT INTO currency_exchanges (id, trip_id, owner_id, date, jpy_paid, foreign_amount, currency, memo, version, created_at, updated_at) VALUES ('c1', ?, ?, '2026-12-20', 30000, 20000, 'EUR', '', 1, '', '')").bind(TRIP, A),
        db.prepare("INSERT INTO kot_draws (expense_id, effect_id, created_at, message_id, area_id) VALUES ('x1', 'dash', '2026-12-21T10:00:00.000Z', 'm', NULL)"),
        insNote('n1', B, 'expense_added', 'k1', '2026-12-21T12:00:00.000Z'),
        insNote('n2', A, 'settlement_complete', 'k2', null),
      ])
      const dump = async () => ({
        expenses: (await db.prepare('SELECT id, trip_id, payer_id, date, title, method, currency, amount, confirmed_jpy, shares, version, created_at, updated_at FROM expenses ORDER BY id').all()).results,
        exchanges: (await db.prepare('SELECT * FROM currency_exchanges ORDER BY id').all()).results,
        draws: (await db.prepare('SELECT seq, expense_id, effect_id, created_at, message_id, area_id FROM kot_draws ORDER BY seq').all()).results,
        notes: (await db.prepare('SELECT * FROM notifications ORDER BY id').all()).results,
      })
      const pre = await dump()
      await applyMigration(db as unknown as Db, FILES[5])
      expect(await dump()).toEqual(pre)
      const post = (await db.prepare('SELECT created_by_member_id AS c FROM expenses').all<{ c: string | null }>()).results
      expect(post.every((r) => r.c === null)).toBe(true)
      expect((await db.prepare('SELECT backfilled AS b FROM kot_draws').all<{ b: number | null }>()).results.every((r) => r.b === null)).toBe(true)
      // event_key は UNIQUE のまま、milestone の種類も入る
      await expect(insNote('n3', A, 'expense_added', 'k2', null).run()).rejects.toThrow()
      await insNote('n4', A, 'milestone', 'milestone:first_expense:' + A, null).run()

      // API 経由の状態も同じ
      const env2: Env = { DB: db as unknown as D1Database, PASSCODE: PASS, SESSION_SECRET: SECRET }
      const login2 = await app.request(`${BASE}/api/login`, { method: 'POST', headers: H, body: JSON.stringify({ passcode: PASS }) }, env2)
      const ck = (login2.headers.get('set-cookie') ?? '').split(';')[0]
      const st = (await (await app.request(`${BASE}/api/state`, { headers: { ...H, cookie: ck } }, env2)).json()) as AppState
      expect(st.expenses.map((e) => [e.id, e.amount, e.confirmedJpy, e.version, e.createdBy])).toEqual([
        ['x1', 3200, 5600, 1, null],
        ['x2', 1000, null, 3, null],
      ])
    } finally {
      await mf2.dispose()
    }
  })
})
