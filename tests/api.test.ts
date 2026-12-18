import { readFileSync } from 'node:fs'
import path from 'node:path'
import { Miniflare } from 'miniflare'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, type Env } from '../src/worker/app'
import type { AppState, Expense } from '../src/shared/types'

const A = '00000000-0000-4000-8000-0000000000a1'
const B = '00000000-0000-4000-8000-0000000000a2'
const PASS = 'test-passcode-for-vitest-0123456789'
const SECRET = 'test-session-secret-for-vitest-0123456789abcdef'

let mf: Miniflare
let env: Env
const app = createApp()

async function reset() {
  const db = env.DB
  await db.batch([
    db.prepare('DELETE FROM expenses'),
    db.prepare('DELETE FROM currency_exchanges'),
    db.prepare('DELETE FROM exchange_rate_settings'),
  ])
}

beforeAll(async () => {
  mf = new Miniflare({
    modules: true,
    script: 'export default { fetch() { return new Response("ok") } }',
    d1Databases: { DB: 'test-db' },
  })
  const db = await mf.getD1Database('DB')
  const sql = readFileSync(path.join(import.meta.dirname, '../migrations/0001_init.sql'), 'utf8')
  // コメント行を除いて文ごとに実行
  const stmts = sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
  for (const s of stmts) await db.prepare(s).run()
  env = { DB: db as unknown as D1Database, PASSCODE: PASS, SESSION_SECRET: SECRET }
})

afterAll(async () => {
  await mf?.dispose()
})

beforeEach(reset)

const BASE = 'https://tabiwari.example.com'
const H = { 'content-type': 'application/json', 'x-requested-with': 'tabiwari' }

async function login(): Promise<string> {
  const res = await app.request(`${BASE}/api/login`, { method: 'POST', headers: H, body: JSON.stringify({ passcode: PASS }) }, env)
  expect(res.status).toBe(200)
  const setCookie = res.headers.get('set-cookie') ?? ''
  expect(setCookie).toMatch(/HttpOnly/i)
  expect(setCookie).toMatch(/Secure/i)
  expect(setCookie).toMatch(/SameSite=Strict/i)
  return setCookie.split(';')[0]
}

async function call(cookie: string, method: string, path: string, body?: unknown) {
  return app.request(
    `${BASE}${path}`,
    { method, headers: { ...H, cookie }, body: body === undefined ? undefined : JSON.stringify(body) },
    env,
  )
}

const expenseBody = (over: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(),
  payerId: A,
  date: '2026-06-01',
  title: 'ランチ',
  method: 'cash',
  currency: 'EUR',
  amount: 2350,
  confirmedJpy: null,
  shares: { [A]: 50, [B]: 50 },
  ...over,
})

async function getState(cookie: string): Promise<AppState> {
  return (await (await call(cookie, 'GET', '/api/state')).json()) as AppState
}

describe('認証', () => {
  it('未認証ではすべてのデータAPIが401', async () => {
    const targets: [string, string][] = [
      ['GET', '/api/state'],
      ['GET', '/api/session'],
      ['POST', '/api/expenses'],
      ['PUT', `/api/expenses/${crypto.randomUUID()}`],
      ['PUT', `/api/expenses/${crypto.randomUUID()}/confirm`],
      ['DELETE', `/api/expenses/${crypto.randomUUID()}`],
      ['POST', '/api/exchanges'],
      ['PUT', `/api/exchanges/${crypto.randomUUID()}`],
      ['DELETE', `/api/exchanges/${crypto.randomUUID()}`],
      ['PUT', '/api/trip'],
      ['PUT', `/api/members/${A}`],
      ['PUT', '/api/rates/EUR'],
    ]
    for (const [m, p] of targets) {
      const res = await app.request(`${BASE}${p}`, { method: m, headers: H, body: m === 'GET' || m === 'DELETE' ? undefined : '{}' }, env)
      expect(res.status, `${m} ${p}`).toBe(401)
    }
  })

  it('改ざんされた・期限切れの Cookie は拒否される', async () => {
    const cookie = await login()
    const bad = cookie.slice(0, -3) + 'AAA'
    expect((await call(bad, 'GET', '/api/state')).status).toBe(401)
    expect((await call('tw_session=garbage', 'GET', '/api/state')).status).toBe(401)
  })

  it('パスコードが違うとログインできない', async () => {
    const res = await app.request(`${BASE}/api/login`, { method: 'POST', headers: H, body: JSON.stringify({ passcode: 'wrong' }) }, env)
    expect(res.status).toBe(401)
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  it('更新系は CSRF ヘッダーまたは Origin が不正だと403', async () => {
    const cookie = await login()
    const noHeader = await app.request(
      `${BASE}/api/trip`,
      { method: 'PUT', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'x' }) },
      env,
    )
    expect(noHeader.status).toBe(403)
    const evil = await app.request(
      `${BASE}/api/trip`,
      { method: 'PUT', headers: { ...H, cookie, origin: 'https://evil.example.org' }, body: JSON.stringify({ name: 'x' }) },
      env,
    )
    expect(evil.status).toBe(403)
  })

  it('ログアウトするとCookieが破棄される', async () => {
    const cookie = await login()
    const res = await call(cookie, 'POST', '/api/logout')
    expect(res.headers.get('set-cookie')).toMatch(/Max-Age=0|Expires=/i)
  })
})

describe('初期データ', () => {
  it('旅行名・メンバーがあり、サンプル支出は無い', async () => {
    const cookie = await login()
    const s = await getState(cookie)
    expect(s.trip.name).toBe('ヨーロッパ旅行 2026')
    expect(s.members).toHaveLength(2)
    expect(s.expenses).toEqual([])
    expect(s.exchanges).toEqual([])
    expect(s.rates).toEqual([])
  })
})

describe('支出の登録・編集・削除', () => {
  it('登録 → 取得 → 編集 → 削除', async () => {
    const cookie = await login()
    const body = expenseBody()
    const created = await call(cookie, 'POST', '/api/expenses', body)
    expect(created.status).toBe(201)
    let s = await getState(cookie)
    expect(s.expenses).toHaveLength(1)
    expect(s.expenses[0]).toMatchObject({ title: 'ランチ', amount: 2350, version: 1, shares: { [A]: 50, [B]: 50 } })

    const upd = await call(cookie, 'PUT', `/api/expenses/${body.id}`, { ...body, title: 'ディナー', amount: 4000, expectedVersion: 1 })
    expect(upd.status).toBe(200)
    s = await getState(cookie)
    expect(s.expenses[0]).toMatchObject({ title: 'ディナー', amount: 4000, version: 2 })

    const del = await call(cookie, 'DELETE', `/api/expenses/${body.id}?v=2`)
    expect(del.status).toBe(200)
    expect((await getState(cookie)).expenses).toHaveLength(0)
  })

  it('内容が空でも登録できる', async () => {
    const cookie = await login()
    const res = await call(cookie, 'POST', '/api/expenses', expenseBody({ title: '' }))
    expect(res.status).toBe(201)
  })

  it('二重登録を防ぐ: 同じIDの再送は1件のまま', async () => {
    const cookie = await login()
    const body = expenseBody()
    const r1 = await call(cookie, 'POST', '/api/expenses', body)
    const r2 = await call(cookie, 'POST', '/api/expenses', body)
    expect(r1.status).toBe(201)
    expect(r2.status).toBe(201)
    expect((await getState(cookie)).expenses).toHaveLength(1)
  })

  it('同時編集: 古いバージョンでの更新・削除は409で、上書きされない', async () => {
    const cookie = await login()
    const body = expenseBody()
    await call(cookie, 'POST', '/api/expenses', body)
    const ok = await call(cookie, 'PUT', `/api/expenses/${body.id}`, { ...body, title: 'A端末', expectedVersion: 1 })
    expect(ok.status).toBe(200)
    const stale = await call(cookie, 'PUT', `/api/expenses/${body.id}`, { ...body, title: 'B端末', expectedVersion: 1 })
    expect(stale.status).toBe(409)
    expect((await getState(cookie)).expenses[0].title).toBe('A端末')
    expect((await call(cookie, 'DELETE', `/api/expenses/${body.id}?v=1`)).status).toBe(409)
    expect((await getState(cookie)).expenses).toHaveLength(1)
  })

  it('削除の再送は成功扱い（冪等）', async () => {
    const cookie = await login()
    const body = expenseBody()
    await call(cookie, 'POST', '/api/expenses', body)
    expect((await call(cookie, 'DELETE', `/api/expenses/${body.id}`)).status).toBe(200)
    expect((await call(cookie, 'DELETE', `/api/expenses/${body.id}`)).status).toBe(200)
  })

  it('サーバー側でもバリデーションする', async () => {
    const cookie = await login()
    const bad = [
      expenseBody({ amount: 0 }),
      expenseBody({ amount: 12.5 }),
      expenseBody({ currency: 'USD' }),
      expenseBody({ date: '2026-02-30' }),
      expenseBody({ shares: { [A]: 60, [B]: 60 } }),
      expenseBody({ shares: { [A]: 100 } }),
      expenseBody({ payerId: crypto.randomUUID() }),
    ]
    for (const b of bad) expect((await call(cookie, 'POST', '/api/expenses', b)).status).toBe(400)
    expect((await getState(cookie)).expenses).toHaveLength(0)
  })

  it('カード請求額: 確定→修正→取り消し', async () => {
    const cookie = await login()
    const body = expenseBody({ method: 'card' })
    await call(cookie, 'POST', '/api/expenses', body)
    let r = await call(cookie, 'PUT', `/api/expenses/${body.id}/confirm`, { confirmedJpy: 4321, expectedVersion: 1 })
    expect(r.status).toBe(200)
    expect(((await r.json()) as Expense).confirmedJpy).toBe(4321)
    r = await call(cookie, 'PUT', `/api/expenses/${body.id}/confirm`, { confirmedJpy: 4400, expectedVersion: 2 })
    expect(((await r.json()) as Expense).confirmedJpy).toBe(4400)
    r = await call(cookie, 'PUT', `/api/expenses/${body.id}/confirm`, { confirmedJpy: null, expectedVersion: 3 })
    expect(((await r.json()) as Expense).confirmedJpy).toBeNull()
  })

  it('現金・日本円の支出には確定額を持たせない', async () => {
    const cookie = await login()
    const cash = expenseBody({ method: 'cash', confirmedJpy: 999 })
    await call(cookie, 'POST', '/api/expenses', cash)
    const jpy = expenseBody({ method: 'card', currency: 'JPY', confirmedJpy: 999 })
    await call(cookie, 'POST', '/api/expenses', jpy)
    const s = await getState(cookie)
    expect(s.expenses.every((e) => e.confirmedJpy === null)).toBe(true)
    const r = await call(cookie, 'PUT', `/api/expenses/${cash.id}/confirm`, { confirmedJpy: 100, expectedVersion: 1 })
    expect(r.status).toBe(422)
  })

  it('金額や支払い方法を変えたとき、古い確定額の持ち越しを拒否する', async () => {
    const cookie = await login()
    const body = expenseBody({ method: 'card', confirmedJpy: 4000 })
    await call(cookie, 'POST', '/api/expenses', body)
    const carry = await call(cookie, 'PUT', `/api/expenses/${body.id}`, { ...body, amount: 9999, expectedVersion: 1 })
    expect(carry.status).toBe(422)
    expect(((await carry.json()) as { error: { code: string } }).error.code).toBe('RECONFIRM_REQUIRED')
    const cleared = await call(cookie, 'PUT', `/api/expenses/${body.id}`, { ...body, amount: 9999, confirmedJpy: null, expectedVersion: 1 })
    expect(cleared.status).toBe(200)
    // 金額以外（内容）の変更なら確定額は維持できる
    const again = await call(cookie, 'PUT', `/api/expenses/${body.id}/confirm`, { confirmedJpy: 5000, expectedVersion: 2 })
    expect(again.status).toBe(200)
    const titleOnly = await call(cookie, 'PUT', `/api/expenses/${body.id}`, { ...body, amount: 9999, confirmedJpy: 5000, title: '変更', expectedVersion: 3 })
    expect(titleOnly.status).toBe(200)
  })
})

describe('両替の登録・編集・削除', () => {
  const exBody = (over: Record<string, unknown> = {}) => ({
    id: crypto.randomUUID(),
    ownerId: A,
    date: '2026-06-01',
    jpyPaid: 30000,
    foreignAmount: 16500,
    currency: 'EUR',
    memo: '',
    ...over,
  })

  it('登録・編集・削除と二重登録防止', async () => {
    const cookie = await login()
    const b = exBody()
    expect((await call(cookie, 'POST', '/api/exchanges', b)).status).toBe(201)
    expect((await call(cookie, 'POST', '/api/exchanges', b)).status).toBe(201)
    let s = await getState(cookie)
    expect(s.exchanges).toHaveLength(1)
    const upd = await call(cookie, 'PUT', `/api/exchanges/${b.id}`, { ...b, jpyPaid: 31000, expectedVersion: 1 })
    expect(upd.status).toBe(200)
    s = await getState(cookie)
    expect(s.exchanges[0]).toMatchObject({ jpyPaid: 31000, version: 2 })
    expect((await call(cookie, 'PUT', `/api/exchanges/${b.id}`, { ...b, expectedVersion: 1 })).status).toBe(409)
    expect((await call(cookie, 'DELETE', `/api/exchanges/${b.id}?v=2`)).status).toBe(200)
    expect((await getState(cookie)).exchanges).toHaveLength(0)
  })

  it('JPY は両替の通貨に指定できない / 金額0は拒否', async () => {
    const cookie = await login()
    expect((await call(cookie, 'POST', '/api/exchanges', exBody({ currency: 'JPY' }))).status).toBe(400)
    expect((await call(cookie, 'POST', '/api/exchanges', exBody({ foreignAmount: 0 }))).status).toBe(400)
  })
})

describe('設定', () => {
  it('旅行名・メンバー名・暫定レートを変更できる', async () => {
    const cookie = await login()
    expect((await call(cookie, 'PUT', '/api/trip', { name: '秋の旅' })).status).toBe(200)
    expect((await call(cookie, 'PUT', `/api/members/${A}`, { name: 'タロウ' })).status).toBe(200)
    expect((await call(cookie, 'PUT', '/api/rates/EUR', { rateMicro: 180_500_000 })).status).toBe(200)
    expect((await call(cookie, 'PUT', '/api/rates/EUR', { rateMicro: 181_000_000 })).status).toBe(200)
    let s = await getState(cookie)
    expect(s.trip.name).toBe('秋の旅')
    expect(s.members[0].name).toBe('タロウ')
    expect(s.rates).toEqual([{ currency: 'EUR', rateMicro: 181_000_000 }])
    expect((await call(cookie, 'PUT', '/api/rates/EUR', { rateMicro: null })).status).toBe(200)
    s = await getState(cookie)
    expect(s.rates).toEqual([])
    expect((await call(cookie, 'PUT', '/api/rates/JPY', { rateMicro: 1 })).status).toBe(400)
    await call(cookie, 'PUT', '/api/trip', { name: 'ヨーロッパ旅行 2026' })
    await call(cookie, 'PUT', `/api/members/${A}`, { name: 'たつひこ' })
  })
})
