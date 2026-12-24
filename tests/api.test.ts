import { readFileSync } from 'node:fs'
import path from 'node:path'
import { Miniflare } from 'miniflare'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, type Env } from '../src/worker/app'
import type { AppState, Expense } from '../src/shared/types'

const A = '00000000-0000-4000-8000-0000000000a1'
const B = '00000000-0000-4000-8000-0000000000a2'
/** 新規登録にはカテゴリが必要。テスト用に直接投入したカテゴリ */
const CAT = '00000000-0000-4000-8000-0000000ca001'
const PASS = 'test-passcode-for-vitest-0123456789'
const SECRET = 'test-session-secret-for-vitest-0123456789abcdef'

const MIGRATIONS = ['0001_init.sql', '0002_wallets.sql', '0003_kot_draws.sql', '0004_classification.sql', '0005_push.sql', '0006_finale.sql']

/** コメント行を除いて文ごとに実行する（マイグレーションは文字列リテラル内に ; を含まない） */
async function applyMigration(db: { prepare(q: string): { run(): Promise<unknown> } }, file: string) {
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
/** コットの抽選に使う乱数。テストごとに差し替える */
let rngImpl: () => number = Math.random
const app = createApp({ rng: () => rngImpl() })

async function reset() {
  const db = env.DB
  await db.batch([
    db.prepare('DELETE FROM expenses'),
    db.prepare('DELETE FROM currency_exchanges'),
    db.prepare('DELETE FROM exchange_rate_settings'),
    db.prepare('DELETE FROM wallets'),
    db.prepare('DELETE FROM kot_draws'),
  ])
  rngImpl = Math.random
}

beforeAll(async () => {
  mf = new Miniflare({
    modules: true,
    script: 'export default { fetch() { return new Response("ok") } }',
    d1Databases: { DB: 'test-db' },
  })
  const db = await mf.getD1Database('DB')
  for (const file of MIGRATIONS) await applyMigration(db, file)
  await db
    .prepare("INSERT INTO categories (id, trip_id, name, emoji, color, sort_order, created_at) SELECT ?, id, '食事', NULL, '#0f5a4b', 0, '2026-01-01T00:00:00.000Z' FROM trips LIMIT 1")
    .bind(CAT)
    .run()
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
  categoryId: CAT,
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
      ['GET', '/api/kot'],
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
      ['POST', '/api/wallets'],
      ['PUT', `/api/wallets/${crypto.randomUUID()}`],
      ['DELETE', `/api/wallets/${crypto.randomUUID()}`],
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
    expect(s.wallets).toEqual([])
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

describe('外貨ウォレット', () => {
  async function addWallet(cookie: string, name = 'Revolut') {
    const id = crypto.randomUUID()
    const r = await call(cookie, 'POST', '/api/wallets', { id, name })
    expect(r.status).toBe(201)
    return id
  }

  it('ウォレットを自由な名前で追加・名称変更でき、二重登録されない', async () => {
    const cookie = await login()
    const id = crypto.randomUUID()
    expect((await call(cookie, 'POST', '/api/wallets', { id, name: 'Revolut' })).status).toBe(201)
    expect((await call(cookie, 'POST', '/api/wallets', { id, name: 'Revolut' })).status).toBe(201)
    await addWallet(cookie, 'Wise')
    let s = await getState(cookie)
    expect(s.wallets.map((w) => w.name)).toEqual(['Revolut', 'Wise'])
    expect((await call(cookie, 'PUT', `/api/wallets/${id}`, { name: 'みずほ外貨' })).status).toBe(200)
    s = await getState(cookie)
    expect(s.wallets[0].name).toBe('みずほ外貨')
    expect((await call(cookie, 'POST', '/api/wallets', { id: crypto.randomUUID(), name: '  ' })).status).toBe(400)
  })

  it('ウォレット払いの支出を登録でき、実際の円負担額の入力・修正・取り消しができる', async () => {
    const cookie = await login()
    const w = await addWallet(cookie)
    const body = expenseBody({ method: 'wallet', walletId: w })
    expect((await call(cookie, 'POST', '/api/expenses', body)).status).toBe(201)
    let r = await call(cookie, 'PUT', `/api/expenses/${body.id}/confirm`, { confirmedJpy: 4321, expectedVersion: 1 })
    expect(((await r.json()) as Expense).confirmedJpy).toBe(4321)
    r = await call(cookie, 'PUT', `/api/expenses/${body.id}/confirm`, { confirmedJpy: null, expectedVersion: 2 })
    expect(((await r.json()) as Expense).confirmedJpy).toBeNull()
    const s = await getState(cookie)
    expect(s.expenses[0]).toMatchObject({ method: 'wallet', walletId: w })
  })

  it('ウォレット払いにはウォレットが必須。他の支払い方法では walletId は保存されない', async () => {
    const cookie = await login()
    const w = await addWallet(cookie)
    expect((await call(cookie, 'POST', '/api/expenses', expenseBody({ method: 'wallet', walletId: null }))).status).toBe(400)
    expect((await call(cookie, 'POST', '/api/expenses', expenseBody({ method: 'wallet', walletId: crypto.randomUUID() }))).status).toBe(400)
    const cash = expenseBody({ method: 'cash', walletId: w })
    expect((await call(cookie, 'POST', '/api/expenses', cash)).status).toBe(201)
    expect((await getState(cookie)).expenses[0].walletId).toBeNull()
  })

  it('両替の取得先（ウォレット）を保存できる。省略すると現金', async () => {
    const cookie = await login()
    const w = await addWallet(cookie)
    const base = { ownerId: A, date: '2026-06-01', jpyPaid: 30000, foreignAmount: 16500, currency: 'EUR', memo: '' }
    const cash = { id: crypto.randomUUID(), ...base }
    const viaWallet = { id: crypto.randomUUID(), ...base, sourceWalletId: w }
    expect((await call(cookie, 'POST', '/api/exchanges', cash)).status).toBe(201)
    expect((await call(cookie, 'POST', '/api/exchanges', viaWallet)).status).toBe(201)
    const s = await getState(cookie)
    expect(s.exchanges.find((x) => x.id === cash.id)?.sourceWalletId).toBeNull()
    expect(s.exchanges.find((x) => x.id === viaWallet.id)?.sourceWalletId).toBe(w)
    expect((await call(cookie, 'POST', '/api/exchanges', { id: crypto.randomUUID(), ...base, sourceWalletId: crypto.randomUUID() })).status).toBe(400)
    // 取得先の付け替え
    const upd = await call(cookie, 'PUT', `/api/exchanges/${viaWallet.id}`, { ...viaWallet, sourceWalletId: null, expectedVersion: 1 })
    expect(upd.status).toBe(200)
  })

  it('使用中のウォレットは削除できず、未使用なら削除できる', async () => {
    const cookie = await login()
    const used = await addWallet(cookie, 'Revolut')
    const unused = await addWallet(cookie, 'Wise')
    await call(cookie, 'POST', '/api/expenses', expenseBody({ method: 'wallet', walletId: used }))
    expect((await call(cookie, 'DELETE', `/api/wallets/${used}`)).status).toBe(409)
    expect((await call(cookie, 'DELETE', `/api/wallets/${unused}`)).status).toBe(200)
    const viaExchange = await addWallet(cookie, 'Other')
    await call(cookie, 'POST', '/api/exchanges', {
      id: crypto.randomUUID(), ownerId: A, date: '2026-06-01', jpyPaid: 1000, foreignAmount: 500, currency: 'EUR', memo: '', sourceWalletId: viaExchange,
    })
    expect((await call(cookie, 'DELETE', `/api/wallets/${viaExchange}`)).status).toBe(409)
    expect((await getState(cookie)).wallets.map((w) => w.id)).toEqual([used, viaExchange])
  })
})

describe('マイグレーション 0001 → 0002（既存データの互換性）', () => {
  it('既存の支出・両替は内容が保たれ、両替は現金、支出はウォレットなしになる', async () => {
    const old = new Miniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok") } }',
      d1Databases: { DB: 'old-db' },
    })
    try {
      const db = await old.getD1Database('DB')
      await applyMigration(db, '0001_init.sql')
      const trip = '00000000-0000-4000-8000-000000000001'
      await db
        .prepare(
          `INSERT INTO expenses (id, trip_id, payer_id, date, title, method, currency, amount, confirmed_jpy, shares, version, created_at, updated_at)
           VALUES ('e-old', ?, ?, '2026-06-01', '旧データ', 'card', 'EUR', 2350, 4321, '{}', 3, 't', 't')`,
        )
        .bind(trip, A)
        .run()
      await db
        .prepare(
          `INSERT INTO currency_exchanges (id, trip_id, owner_id, date, jpy_paid, foreign_amount, currency, memo, version, created_at, updated_at)
           VALUES ('x-old', ?, ?, '2026-06-01', 30000, 16500, 'EUR', 'メモ', 2, 't', 't')`,
        )
        .bind(trip, A)
        .run()
      await applyMigration(db, '0002_wallets.sql')
      const e = await db.prepare("SELECT * FROM expenses WHERE id = 'e-old'").first<Record<string, unknown>>()
      expect(e).toMatchObject({ title: '旧データ', method: 'card', amount: 2350, confirmed_jpy: 4321, version: 3, wallet_id: null })
      const x = await db.prepare("SELECT * FROM currency_exchanges WHERE id = 'x-old'").first<Record<string, unknown>>()
      expect(x).toMatchObject({ jpy_paid: 30000, foreign_amount: 16500, memo: 'メモ', version: 2, source_wallet_id: null })
      // 新しい method が通り、不正な method は DB の制約でも弾かれる
      await db
        .prepare(`INSERT INTO expenses (id, trip_id, payer_id, date, method, wallet_id, currency, amount, shares, created_at, updated_at) VALUES ('e-w', ?, ?, '2026-06-01', 'wallet', 'w1', 'EUR', 100, '{}', 't', 't')`)
        .bind(trip, A)
        .run()
      await expect(
        db
          .prepare(`INSERT INTO expenses (id, trip_id, payer_id, date, method, currency, amount, shares, created_at, updated_at) VALUES ('e-bad', ?, ?, '2026-06-01', 'bitcoin', 'EUR', 100, '{}', 't', 't')`)
          .bind(trip, A)
          .run(),
      ).rejects.toThrow()
    } finally {
      await old.dispose()
    }
  })
})
