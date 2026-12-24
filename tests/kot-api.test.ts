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
/** コットの抽選に使う乱数。テストごとに差し替える */
let rngImpl: () => number = Math.random
// 季節の演出（冬・クリスマス）が日付で混ざらないよう、現在時刻は夏に固定する
const app = createApp({ rng: () => rngImpl(), push: { now: () => new Date('2026-06-15T12:00:00Z') } })

beforeAll(async () => {
  mf = new Miniflare({
    modules: true,
    script: 'export default { fetch() { return new Response("ok") } }',
    d1Databases: { DB: 'kot-test-db' },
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

beforeEach(async () => {
  await env.DB.batch([env.DB.prepare('DELETE FROM expenses'), env.DB.prepare('DELETE FROM kot_draws')])
  rngImpl = Math.random
})

const BASE = 'https://tabiwari.example.com'
const H = { 'content-type': 'application/json', 'x-requested-with': 'tabiwari' }

async function login(): Promise<string> {
  const res = await app.request(`${BASE}/api/login`, { method: 'POST', headers: H, body: JSON.stringify({ passcode: PASS }) }, env)
  expect(res.status).toBe(200)
  return (res.headers.get('set-cookie') ?? '').split(';')[0]
}

async function call(cookie: string, method: string, p: string, body?: unknown) {
  return app.request(`${BASE}${p}`, { method, headers: { ...H, cookie }, body: body === undefined ? undefined : JSON.stringify(body) }, env)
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

/** 与えた値を順に返し、尽きたら最後の値を返す乱数 */
const seq = (...v: number[]) => {
  let i = 0
  return () => v[Math.min(i++, v.length - 1)]
}
/** 呼ばれたら失敗する乱数（抽選が走らないこと、抽選失敗でも保存が成功することの検証用） */
const noRng = () => {
  throw new Error('rng must not be called')
}

type Created = Expense & { kot?: { effectId: string; fresh: boolean; firstTime: boolean; message?: { id: string; text: string } } }

async function createExpense(cookie: string, over: Record<string, unknown> = {}): Promise<{ status: number; body: Created }> {
  const res = await call(cookie, 'POST', '/api/expenses', expenseBody(over))
  return { status: res.status, body: (await res.json()) as Created }
}

async function getKot(cookie: string) {
  const res = await call(cookie, 'GET', '/api/kot')
  expect(res.status).toBe(200)
  return (await res.json()) as { found: { effectId: string; count: number }[] }
}

async function drawCount(): Promise<number> {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM kot_draws').first<{ n: number }>()
  return r?.n ?? 0
}

async function clearDraws(): Promise<void> {
  await env.DB.prepare('DELETE FROM kot_draws').run()
}

describe('コット図鑑 API', () => {
  it('新しい支出を登録すると抽選結果が返り、図鑑に載る', async () => {
    const cookie = await login()
    rngImpl = seq(0.1, 0) // 通常グループの先頭
    const { status, body } = await createExpense(cookie)
    expect(status).toBe(201)
    expect(body.kot).toMatchObject({ effectId: 'dash', fresh: true, firstTime: true })
    expect(body.kot?.message?.id).toBeTruthy()
    expect((await getKot(cookie)).found).toMatchObject([{ effectId: 'dash', count: 1 }])
  })

  it('直近3件は除外され、4件前の演出は再び出る。再び出ても firstTime は初回だけ', async () => {
    const cookie = await login()
    const out: { id: string; first: boolean }[] = []
    for (let i = 0; i < 5; i++) {
      rngImpl = seq(0.1, 0) // 毎回「候補の先頭」を選ぶ
      const k = (await createExpense(cookie)).body.kot!
      out.push({ id: k.effectId, first: k.firstTime })
    }
    expect(out.map((o) => o.id)).toEqual(['dash', 'stroll', 'hello', 'sit', 'dash'])
    expect(out.map((o) => o.first)).toEqual([true, true, true, true, false])
  })

  it('同じ支出の再送では再抽選も再演もしない（fresh: false）', async () => {
    const cookie = await login()
    const body = expenseBody()
    rngImpl = seq(0.1, 0)
    const first = (await (await call(cookie, 'POST', '/api/expenses', body)).json()) as Created
    expect(first.kot?.fresh).toBe(true)
    rngImpl = noRng // 再送で抽選が走れば乱数が例外を投げる
    const res = await call(cookie, 'POST', '/api/expenses', body)
    expect(res.status).toBe(201)
    const again = (await res.json()) as Created
    expect(again.kot).toMatchObject({ effectId: 'dash', fresh: false, firstTime: false })
    expect(again.kot?.message).toEqual(first.kot?.message) // 再送でも同じひとこと
    expect(await drawCount()).toBe(1)
    expect((await getKot(cookie)).found).toMatchObject([{ effectId: 'dash', count: 1 }])
    expect((await getState(cookie)).expenses).toHaveLength(1)
  })

  it('同じ支出の同時登録でも抽選は 1 件で、fresh は 1 つだけ', async () => {
    const cookie = await login()
    const body = expenseBody()
    rngImpl = seq(0.1, 0)
    const rs = await Promise.all([1, 2, 3].map(() => call(cookie, 'POST', '/api/expenses', body)))
    expect(rs.map((r) => r.status)).toEqual([201, 201, 201])
    const bodies = (await Promise.all(rs.map((r) => r.json()))) as Created[]
    expect(bodies.filter((b) => b.kot?.fresh).length).toBe(1)
    expect(await drawCount()).toBe(1)
    expect((await getState(cookie)).expenses).toHaveLength(1)
  })

  it('別々の支出を同時に登録しても、それぞれ 1 件ずつ記録される', async () => {
    const cookie = await login()
    rngImpl = seq(0.1, 0.5)
    const rs = await Promise.all([1, 2, 3, 4].map(() => call(cookie, 'POST', '/api/expenses', expenseBody())))
    expect(rs.every((r) => r.status === 201)).toBe(true)
    expect(await drawCount()).toBe(4)
    expect((await getState(cookie)).expenses).toHaveLength(4)
  })

  it('条件付きの演出は、条件が揃ったときだけSuper Rare 枠に加わる（支払い方法・時間帯・境界）', async () => {
    const cookie = await login()
    // 1 件ずつ抽選し、直近の除外に影響されないよう毎回履歴を空にする
    const pick = async (over: Record<string, unknown>, roll: number, idx: number) => {
      rngImpl = seq(roll, idx)
      const id = (await createExpense(cookie, over)).body.kot!.effectId
      await clearDraws()
      return id
    }
    // Super Rare 枠の候補は king, parade, giant, suitcase の後ろに、成立した条件が morning, night, cash, card の順で加わる
    expect(await pick({ method: 'card', localHour: 7 }, 0.9, 0.99)).toBe('card') // 末尾
    expect(await pick({ method: 'card', localHour: 7 }, 0.9, 0.8)).toBe('morning') // 6 候補の 5 番目
    expect(await pick({ method: 'cash', localHour: 23 }, 0.9, 0.99)).toBe('cash')
    expect(await pick({ method: 'cash', localHour: 23 }, 0.9, 0.8)).toBe('night')
    // 時間帯の境界。card は常に付くので、時間帯が成立すると候補が 6 件で idx 0.7 は 5 番目、成立しないと 5 件で 4 番目(suitcase)
    const expected: [number, string][] = [
      [3, 'night'],
      [4, 'night'],
      [5, 'morning'],
      [9, 'morning'],
      [10, 'suitcase'],
      [21, 'suitcase'],
      [22, 'night'],
      [0, 'night'],
    ]
    for (const [h, want] of expected) expect(await pick({ method: 'card', localHour: h }, 0.9, 0.7), `${h}時`).toBe(want)
    // 時刻が無ければ時間帯の条件は効かない
    expect(await pick({ method: 'card' }, 0.9, 0.7)).toBe('suitcase')
    // Super Rare 枠以外では条件付きの演出は出ない
    expect(await pick({ method: 'card', localHour: 7 }, 0.1, 0.99)).toBe('read') // 通常の末尾
    expect(await pick({ method: 'card', localHour: 7 }, 0.8, 0.99)).toBe('munch') // レアの末尾
    // 支出額は問わない
    expect(await pick({ method: 'card', amount: 1 }, 0.9, 0.99)).toBe('card')
    expect(await pick({ method: 'card', amount: 999_999_999 }, 0.9, 0.99)).toBe('card')
  })

  it('編集・確定額の更新・削除では抽選せず、削除しても発見は残る', async () => {
    const cookie = await login()
    rngImpl = seq(0.1, 0)
    const { body } = await createExpense(cookie, { method: 'card' })
    rngImpl = noRng
    const edit = await call(cookie, 'PUT', `/api/expenses/${body.id}`, {
      ...expenseBody({ id: body.id, method: 'card', title: '更新' }),
      expectedVersion: 1,
    })
    expect(edit.status).toBe(200)
    expect(((await edit.json()) as Created).kot).toBeUndefined()
    const conf = await call(cookie, 'PUT', `/api/expenses/${body.id}/confirm`, { confirmedJpy: 4000, expectedVersion: 2 })
    expect(conf.status).toBe(200)
    expect(((await conf.json()) as Created).kot).toBeUndefined()
    expect((await call(cookie, 'DELETE', `/api/expenses/${body.id}?v=3`)).status).toBe(200)
    expect((await getState(cookie)).expenses).toHaveLength(0)
    expect((await getKot(cookie)).found).toMatchObject([{ effectId: 'dash', count: 1 }])
    expect(await drawCount()).toBe(1)
  })

  it('抽選に失敗しても支出は保存され成功として返る。後の再送でも遡及抽選しない', async () => {
    const cookie = await login()
    // 1) 乱数が例外を投げる
    rngImpl = noRng
    const body = expenseBody()
    const r1 = await call(cookie, 'POST', '/api/expenses', body)
    expect(r1.status).toBe(201)
    expect(((await r1.json()) as Created).kot).toBeUndefined()
    // 2) 再送しても、抽選前だった支出に遡って抽選しない
    rngImpl = seq(0.1, 0)
    const r2 = await call(cookie, 'POST', '/api/expenses', body)
    expect(r2.status).toBe(201)
    expect(((await r2.json()) as Created).kot).toBeUndefined()
    expect(await drawCount()).toBe(0)
    expect((await getState(cookie)).expenses).toHaveLength(1)
    // 3) 図鑑のテーブルが使えない状態でも保存は成功する
    await env.DB.prepare('ALTER TABLE kot_draws RENAME TO kot_draws_off').run()
    try {
      const r3 = await createExpense(cookie)
      expect(r3.status).toBe(201)
      expect(r3.body.kot).toBeUndefined()
      expect((await getState(cookie)).expenses).toHaveLength(2)
    } finally {
      await env.DB.prepare('ALTER TABLE kot_draws_off RENAME TO kot_draws').run()
    }
  })

  it('図鑑はふたりで同じ内容を共有する（セッションごとの差がない）', async () => {
    const c1 = await login()
    const c2 = await login()
    rngImpl = seq(0.1, 0)
    await createExpense(c1)
    rngImpl = seq(0.1, 0.5)
    await createExpense(c2)
    const a = await getKot(c1)
    const b = await getKot(c2)
    expect(a).toEqual(b)
    expect(a.found.reduce((n, f) => n + f.count, 0)).toBe(2)
  })

  it('図鑑の記録は支出の内容を複製しない', async () => {
    const cookie = await login()
    rngImpl = seq(0.1, 0)
    await createExpense(cookie, { title: '秘密のランチ', amount: 123456 })
    const cols = await env.DB.prepare("SELECT name FROM pragma_table_info('kot_draws')").all<{ name: string }>()
    expect(cols.results.map((c) => c.name).sort()).toEqual(['area_id', 'backfilled', 'created_at', 'effect_id', 'expense_id', 'message_id', 'seq'])
    const dump = JSON.stringify((await env.DB.prepare('SELECT * FROM kot_draws').all()).results)
    expect(dump).not.toContain('秘密のランチ')
    expect(dump).not.toContain('123456')
    expect(JSON.stringify(await getKot(cookie))).not.toContain('秘密のランチ')
  })

  it('不明な演出 ID が混ざっていても図鑑には出さない / 時刻の不正値は拒否する', async () => {
    const cookie = await login()
    await env.DB.prepare("INSERT INTO kot_draws (expense_id, effect_id, created_at) VALUES ('x', 'no-such-effect', 't')").run()
    expect((await getKot(cookie)).found).toEqual([])
    for (const localHour of [24, -1, 1.5, '7']) {
      const res = await call(cookie, 'POST', '/api/expenses', expenseBody({ localHour }))
      expect(res.status, String(localHour)).toBe(400)
    }
  })

  it('未認証では図鑑も抽選も使えない', async () => {
    const res = await app.request(`${BASE}/api/kot`, { method: 'GET', headers: H }, env)
    expect(res.status).toBe(401)
    const post = await app.request(`${BASE}/api/expenses`, { method: 'POST', headers: H, body: JSON.stringify(expenseBody()) }, env)
    expect(post.status).toBe(401)
    expect(await drawCount()).toBe(0)
  })
})

describe('マイグレーション 0002 → 0003（旧アプリとの互換）', () => {
  it('既存データを保ったまま追加でき、図鑑テーブルを使わない旧来の書き込みもそのまま動く', async () => {
    const old = new Miniflare({
      modules: true,
      script: 'export default { fetch() { return new Response("ok") } }',
      d1Databases: { DB: 'compat-db-0003' },
    })
    try {
      const db = await old.getD1Database('DB')
      await applyMigration(db, '0001_init.sql')
      await applyMigration(db, '0002_wallets.sql')
      const trip = (await db.prepare('SELECT id FROM trips LIMIT 1').first<{ id: string }>())!.id
      await db
        .prepare(
          `INSERT INTO expenses (id, trip_id, payer_id, date, method, currency, amount, shares, created_at, updated_at) VALUES ('e-old', ?, ?, '2026-06-01', 'card', 'EUR', 2350, '{}', 't', 't')`,
        )
        .bind(trip, A)
        .run()
      await applyMigration(db, '0003_kot_draws.sql')
      expect(await db.prepare("SELECT amount FROM expenses WHERE id = 'e-old'").first()).toMatchObject({ amount: 2350 })
      // 旧アプリ相当の書き込み（図鑑テーブルに触れない）
      await db
        .prepare(
          `INSERT INTO expenses (id, trip_id, payer_id, date, method, currency, amount, shares, created_at, updated_at) VALUES ('e-new', ?, ?, '2026-06-02', 'cash', 'JPY', 100, '{}', 't', 't')`,
        )
        .bind(trip, A)
        .run()
      expect((await db.prepare('SELECT COUNT(*) AS n FROM expenses').first<{ n: number }>())!.n).toBe(2)
      expect((await db.prepare('SELECT COUNT(*) AS n FROM kot_draws').first<{ n: number }>())!.n).toBe(0)
    } finally {
      await old.dispose()
    }
  })
})
