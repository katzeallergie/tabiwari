import { readFileSync } from 'node:fs'
import path from 'node:path'
import { Miniflare } from 'miniflare'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { summarize } from '../src/shared/calc'
import { CATEGORY_PALETTE } from '../src/shared/classification'
import type { AppState, Area, Category, Exchange, Expense, Tag } from '../src/shared/types'
import { createApp, type Env } from '../src/worker/app'

const A = '00000000-0000-4000-8000-0000000000a1'
const B = '00000000-0000-4000-8000-0000000000a2'
const TRIP = '00000000-0000-4000-8000-000000000001'
const PASS = 'test-passcode-for-vitest-0123456789'
const SECRET = 'test-session-secret-for-vitest-0123456789abcdef'
const ALL = ['0001_init.sql', '0002_wallets.sql', '0003_kot_draws.sql', '0004_classification.sql', '0005_push.sql', '0006_finale.sql']

// 0004 が投入する初期エリアのID
const AT = '00000000-0000-4000-8000-0000000c0001'
const VIENNA = '00000000-0000-4000-8000-0000000c0101'
const PRAGUE = '00000000-0000-4000-8000-0000000c0201'
const FUSSEN = '00000000-0000-4000-8000-0000000c0304'
const COMMON = '00000000-0000-4000-8000-0000000c0004'

type Db = {
  prepare(q: string): { run(): Promise<unknown>; bind(...v: unknown[]): { run(): Promise<unknown>; first<T>(): Promise<T | null>; all<T>(): Promise<{ results: T[] }> } }
  batch(s: unknown[]): Promise<unknown>
}

function statements(file: string): string[] {
  const sql = readFileSync(path.join(import.meta.dirname, '../migrations', file), 'utf8')
  return sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
}
async function applyMigration(db: Db, file: string) {
  for (const s of statements(file)) await db.prepare(s).run()
}

let mf: Miniflare
let env: Env
const app = createApp()
const BASE = 'https://tabiwari.example.com'
const H = { 'content-type': 'application/json', 'x-requested-with': 'tabiwari' }
let cookie = ''

beforeAll(async () => {
  mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("ok") } }', d1Databases: { DB: 'class-test-db' } })
  const db = (await mf.getD1Database('DB')) as unknown as Db
  for (const f of ALL) await applyMigration(db, f)
  env = { DB: db as unknown as D1Database, PASSCODE: PASS, SESSION_SECRET: SECRET }
  const res = await app.request(`${BASE}/api/login`, { method: 'POST', headers: H, body: JSON.stringify({ passcode: PASS }) }, env)
  cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]
})
afterAll(async () => {
  await mf?.dispose()
})

const SEEDED = "id LIKE '00000000-0000-4000-8000-0000000c0%'"
beforeEach(async () => {
  const db = env.DB
  await db.batch([
    db.prepare('DELETE FROM expenses'),
    db.prepare('DELETE FROM expense_tags'),
    db.prepare('DELETE FROM currency_exchanges'),
    db.prepare('DELETE FROM exchange_rate_settings'),
    db.prepare('DELETE FROM categories'),
    db.prepare('DELETE FROM tags'),
    db.prepare(`DELETE FROM areas WHERE NOT (${SEEDED})`),
    db.prepare('DELETE FROM kot_draws'),
    db.prepare("DELETE FROM trips WHERE id <> '" + TRIP + "'"),
  ])
})

async function call(method: string, p: string, body?: unknown) {
  return app.request(`${BASE}${p}`, { method, headers: { ...H, cookie }, body: body === undefined ? undefined : JSON.stringify(body) }, env)
}
async function json<T>(res: Response): Promise<T> {
  return (await res.json()) as T
}
const getState = async () => json<AppState>(await call('GET', '/api/state'))
const uuid = () => crypto.randomUUID()

async function mkCategory(name = '食費', extra: Record<string, unknown> = {}): Promise<Category> {
  const res = await call('POST', '/api/categories', { id: uuid(), name, ...extra })
  expect(res.status).toBe(201)
  return json<Category>(res)
}
async function mkTag(name: string): Promise<Tag> {
  const res = await call('POST', '/api/tags', { id: uuid(), name })
  expect(res.status).toBe(201)
  return json<Tag>(res)
}
const expenseBody = (over: Record<string, unknown> = {}) => ({
  id: uuid(),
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
async function mkExpense(over: Record<string, unknown> = {}): Promise<Expense> {
  const res = await call('POST', '/api/expenses', expenseBody(over))
  expect(res.status).toBe(201)
  return json<Expense>(res)
}
/** 分類導入前の支出（area_id / category_id が NULL）を直接投入する */
async function insertLegacyExpense(over: Partial<{ id: string; amount: number; shares: string }> = {}): Promise<string> {
  const id = over.id ?? uuid()
  await env.DB.prepare(
    "INSERT INTO expenses (id, trip_id, payer_id, date, title, method, currency, amount, shares, version, created_at, updated_at) VALUES (?, ?, ?, '2026-06-01', '昔の支出', 'card', 'JPY', ?, ?, 1, '2026-06-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z')",
  )
    .bind(id, TRIP, A, over.amount ?? 1200, over.shares ?? JSON.stringify({ [A]: 50, [B]: 50 }))
    .run()
  return id
}
async function mkExchange(jpyPaid: number, foreignAmount: number) {
  const res = await call('POST', '/api/exchanges', { id: uuid(), ownerId: A, date: '2026-05-30', jpyPaid, foreignAmount, currency: 'EUR', sourceWalletId: null, memo: '' })
  expect(res.status).toBe(201)
}
const rawRow = (id: string) => env.DB.prepare('SELECT * FROM expenses WHERE id = ?').bind(id).first<Record<string, unknown>>()

describe('マイグレーション 0004', () => {
  it('0003 の状態から 0004 を適用しても、既存の精算結果・換算が一致し、既存支出は未分類のまま', async () => {
    const mf2 = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("ok") } }', d1Databases: { DB: 'mig-db' } })
    try {
      const db = (await mf2.getD1Database('DB')) as unknown as Db
      for (const f of ALL.slice(0, 3)) await applyMigration(db, f)
      const W = '00000000-0000-4000-8000-0000000000b1'
      await db.prepare("INSERT INTO wallets (id, trip_id, name, sort_order, created_at) VALUES ('" + W + "', '" + TRIP + "', 'Revolut', 0, '2026-01-01T00:00:00.000Z')").run()
      const ex = (id: string, payer: string, method: string, cur: string, amt: number, conf: number | null, shares: object, wallet: string | null = null) =>
        db
          .prepare('INSERT INTO expenses (id, trip_id, payer_id, date, title, method, wallet_id, currency, amount, confirmed_jpy, shares, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)')
          .bind(id, TRIP, payer, '2026-06-02', id, method, wallet, cur, amt, conf, JSON.stringify(shares), '2026-06-02T00:00:00.000Z', '2026-06-02T00:00:00.000Z')
          .run()
      await ex('m1', A, 'cash', 'EUR', 10000, null, { [A]: 50, [B]: 50 })
      await ex('m2', B, 'card', 'EUR', 5000, 8100, { [A]: 60, [B]: 40 })
      await ex('m3', A, 'card', 'EUR', 3000, null, { [A]: 100, [B]: 0 }) // 暫定
      await ex('m4', A, 'card', 'JPY', 1001, null, { [A]: 50, [B]: 50 })
      await ex('m5', B, 'wallet', 'EUR', 2000, null, { [A]: 50, [B]: 50 }, W) // 換算待ち
      for (const [id, jpy, fx] of [['x1', 30000, 20000], ['x2', 36000, 20000]] as const) {
        await db
          .prepare("INSERT INTO currency_exchanges (id, trip_id, owner_id, date, jpy_paid, foreign_amount, currency, memo, version, created_at, updated_at) VALUES (?, ?, ?, '2026-05-30', ?, ?, 'EUR', '', 1, '', '')")
          .bind(id, TRIP, A, jpy, fx)
          .run()
      }
      await db.prepare("INSERT INTO exchange_rate_settings (trip_id, currency, rate_micro) VALUES (?, 'EUR', 160000000)").bind(TRIP).run()

      // 0004 の前の状態を、生の行から組み立てる
      const members = [{ id: A, name: 'a', sortOrder: 0 }, { id: B, name: 'b', sortOrder: 1 }]
      const rowsE = (await db.prepare('SELECT * FROM expenses ORDER BY id').bind().all<Record<string, unknown>>()).results
      const rowsX = (await db.prepare('SELECT * FROM currency_exchanges ORDER BY id').bind().all<Record<string, unknown>>()).results
      const toExpense = (r: Record<string, unknown>): Expense =>
        ({
          id: r.id, payerId: r.payer_id, date: r.date, title: r.title, method: r.method, walletId: r.wallet_id, currency: r.currency, amount: r.amount,
          confirmedJpy: r.confirmed_jpy, shares: JSON.parse(r.shares as string), areaId: null, categoryId: null, tagIds: [], version: r.version, createdAt: r.created_at, updatedAt: r.updated_at,
        }) as Expense
      const toExchange = (r: Record<string, unknown>): Exchange =>
        ({ id: r.id, ownerId: r.owner_id, date: r.date, jpyPaid: r.jpy_paid, foreignAmount: r.foreign_amount, currency: r.currency, sourceWalletId: r.source_wallet_id, memo: '', version: 1, createdAt: '', updatedAt: '' }) as Exchange
      const pre: AppState = {
        trip: { id: TRIP, name: 'x' }, members, wallets: [], expenses: rowsE.map(toExpense), exchanges: rowsX.map(toExchange),
        rates: [{ currency: 'EUR', rateMicro: 160_000_000 }], areas: [], categories: [], tags: [],
      }

      await applyMigration(db, ALL[3])

      const env2: Env = { DB: db as unknown as D1Database, PASSCODE: PASS, SESSION_SECRET: SECRET }
      const login2 = await app.request(`${BASE}/api/login`, { method: 'POST', headers: H, body: JSON.stringify({ passcode: PASS }) }, env2)
      const ck = (login2.headers.get('set-cookie') ?? '').split(';')[0]
      const post = (await (await app.request(`${BASE}/api/state`, { headers: { ...H, cookie: ck } }, env2)).json()) as AppState

      const a = summarize(pre)
      const b = summarize(post)
      expect(b.firm).toEqual(a.firm)
      expect(b.withProvisional).toEqual(a.withProvisional)
      expect(b.counts).toEqual(a.counts)
      expect(b.views.map((v) => v.conv)).toEqual(a.views.map((v) => v.conv))
      expect(a.counts).toMatchObject({ cash: 1, confirmed: 2, provisional: 1, pending: 1 })
      // 既存支出は未分類のまま、金額・負担割合なども同一
      for (const e of post.expenses) expect(e).toMatchObject({ areaId: null, categoryId: null, tagIds: [] })
      const stripped = (e: Expense) => ({ ...e, areaId: null, categoryId: null, tagIds: [], createdBy: null })
      expect(post.expenses.map(stripped)).toEqual(pre.expenses.map(stripped))
      expect(post.categories).toEqual([])
      expect(post.tags).toEqual([])
      expect(post.areas).toHaveLength(12)

      // 冪等: 初期エリアの INSERT をもう一度流しても増えない・変わらない
      for (const s of statements(ALL[3]).filter((x) => x.startsWith('INSERT OR IGNORE'))) await db.prepare(s).run()
      const n = await db.prepare('SELECT COUNT(*) AS n FROM areas').bind().first<{ n: number }>()
      expect(n?.n).toBe(12)
    } finally {
      await mf2.dispose()
    }
  })

  it('初期エリア: 3か国・都市・共通・移動。ニュルンベルク等は無く、カテゴリ・タグは0件', async () => {
    const s = await getState()
    const byName = (n: string) => s.areas.find((a) => a.name === n)
    expect(s.areas.filter((a) => a.kind === 'country').map((a) => a.name)).toEqual(['オーストリア', 'チェコ', 'ドイツ'])
    expect(s.areas.filter((a) => a.parentId === AT).map((a) => a.name)).toEqual(['ウィーン', 'ザルツブルク', 'ハルシュタット'])
    const de = s.areas.find((a) => a.name === 'ドイツ')!
    expect(s.areas.filter((a) => a.parentId === de.id).map((a) => a.name)).toEqual(['ドレスデン', 'ベルリン', 'ミュンヘン', 'フュッセン'])
    expect(byName('プラハ')!.parentId).toBe(s.areas.find((a) => a.name === 'チェコ')!.id)
    expect(byName('フュッセン')!.note).toBe('ノイシュヴァンシュタイン城周辺を含む')
    expect(s.areas.find((a) => a.kind === 'common')).toMatchObject({ name: '共通・移動', flag: '🌍' })
    expect(s.areas.some((a) => /ニュルンベルク|ローテンブルク/.test(a.name))).toBe(false)
    expect(s.areas.find((a) => a.name === 'オーストリア')!.flag).toBe('🇦🇹')
    expect(s.categories).toEqual([])
    expect(s.tags).toEqual([])
  })
})

describe('支出の登録・編集と分類', () => {
  it('新規登録はカテゴリ未選択だと拒否される（フォームと独立にAPIでも検証）', async () => {
    expect((await call('POST', '/api/expenses', expenseBody())).status).toBe(400)
    expect((await call('POST', '/api/expenses', expenseBody({ categoryId: null }))).status).toBe(400)
    expect((await getState()).expenses).toHaveLength(0)
    const cat = await mkCategory()
    const ok = await call('POST', '/api/expenses', expenseBody({ categoryId: cat.id }))
    expect(ok.status).toBe(201)
    expect(await json<Expense>(ok)).toMatchObject({ categoryId: cat.id, areaId: null, tagIds: [], version: 1 })
  })

  it('エリア・カテゴリ・タグ付きで登録でき、state に反映される。再送は二重登録にならない', async () => {
    const cat = await mkCategory()
    const tag = await mkTag('お土産')
    const body = expenseBody({ categoryId: cat.id, areaId: PRAGUE, tagIds: [tag.id, tag.id] }) // タグ重複は無視
    expect((await call('POST', '/api/expenses', body)).status).toBe(201)
    expect((await call('POST', '/api/expenses', body)).status).toBe(201)
    const s = await getState()
    expect(s.expenses).toHaveLength(1)
    expect(s.expenses[0]).toMatchObject({ categoryId: cat.id, areaId: PRAGUE, tagIds: [tag.id] })
    expect(s.tags[0].lastUsedAt).not.toBeNull()
  })

  it('既存の未分類支出は null のまま編集・保存できる。分類を送らない更新は分類を変えない', async () => {
    const id = await insertLegacyExpense()
    const base = { id, payerId: A, date: '2026-06-01', title: '編集', method: 'card', currency: 'JPY', amount: 1300, confirmedJpy: null, shares: { [A]: 50, [B]: 50 } }
    const r1 = await call('PUT', `/api/expenses/${id}`, { ...base, expectedVersion: 1 })
    expect(r1.status).toBe(200)
    expect(await json<Expense>(r1)).toMatchObject({ categoryId: null, areaId: null, tagIds: [], version: 2, amount: 1300 })
    const r2 = await call('PUT', `/api/expenses/${id}`, { ...base, categoryId: null, areaId: null, tagIds: [], expectedVersion: 2 })
    expect(r2.status).toBe(200)
    const cat = await mkCategory()
    const r3 = await call('PUT', `/api/expenses/${id}`, { ...base, categoryId: cat.id, areaId: VIENNA, expectedVersion: 3 })
    expect(await json<Expense>(r3)).toMatchObject({ categoryId: cat.id, areaId: VIENNA })
    // 省略 = 変更なし
    const r4 = await call('PUT', `/api/expenses/${id}`, { ...base, title: '再編集', expectedVersion: 4 })
    expect(await json<Expense>(r4)).toMatchObject({ categoryId: cat.id, areaId: VIENNA, title: '再編集' })
    // null = 解除
    const r5 = await call('PUT', `/api/expenses/${id}`, { ...base, areaId: null, expectedVersion: 5 })
    expect(await json<Expense>(r5)).toMatchObject({ categoryId: cat.id, areaId: null })
  })

  it('タグの更新は置き換え、省略は維持。削除すると expense_tags も消える', async () => {
    const cat = await mkCategory()
    const t1 = await mkTag('a')
    const t2 = await mkTag('b')
    const e = await mkExpense({ categoryId: cat.id, tagIds: [t1.id] })
    const base = { ...expenseBody({ id: e.id, categoryId: cat.id }), expectedVersion: 1 }
    const r1 = await json<Expense>(await call('PUT', `/api/expenses/${e.id}`, { ...base, tagIds: [t2.id] }))
    expect(r1.tagIds).toEqual([t2.id])
    const r2 = await json<Expense>(await call('PUT', `/api/expenses/${e.id}`, { ...base, expectedVersion: 2 }))
    expect(r2.tagIds).toEqual([t2.id])
    expect((await call('DELETE', `/api/expenses/${e.id}`)).status).toBe(200)
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM expense_tags').bind().first<{ n: number }>()
    expect(n?.n).toBe(0)
  })

  it('他の旅行・存在しない分類IDは拒否される。旅行間で分類が混在しない', async () => {
    const T2 = '00000000-0000-4000-8000-000000000002'
    const [c2, g2, a2] = [uuid(), uuid(), uuid()]
    await env.DB.batch([
      env.DB.prepare("INSERT INTO trips (id, name) VALUES ('" + T2 + "', '別の旅')"),
      env.DB.prepare("INSERT INTO categories (id, trip_id, name, color, created_at) VALUES ('" + c2 + "', '" + T2 + "', '他旅行', '#000000', '')"),
      env.DB.prepare("INSERT INTO tags (id, trip_id, name, created_at) VALUES ('" + g2 + "', '" + T2 + "', '他タグ', '')"),
      env.DB.prepare("INSERT INTO areas (id, trip_id, kind, name, created_at) VALUES ('" + a2 + "', '" + T2 + "', 'common', '他エリア', '')"),
    ])
    const mine = await mkCategory('自分')
    for (const over of [{ categoryId: c2 }, { categoryId: mine.id, areaId: a2 }, { categoryId: mine.id, tagIds: [g2] }, { categoryId: uuid() }, { categoryId: mine.id, areaId: uuid() }]) {
      expect((await call('POST', '/api/expenses', expenseBody(over))).status, JSON.stringify(over)).toBe(400)
    }
    // 国は支出に付けられない
    expect((await call('POST', '/api/expenses', expenseBody({ categoryId: mine.id, areaId: AT }))).status).toBe(400)
    const s = await getState()
    expect(s.categories.map((c) => c.name)).toEqual(['自分'])
    expect(s.tags).toEqual([])
    expect(s.areas.some((a) => a.id === a2)).toBe(false)
    // 他旅行の支出は一括分類でも触れない
    const foreign = uuid()
    await env.DB.prepare("INSERT INTO expenses (id, trip_id, payer_id, date, title, method, currency, amount, shares, created_at, updated_at) VALUES (?, ?, ?, '2026-06-01', '', 'card', 'JPY', 100, '{}', '', '')").bind(foreign, T2, A).run()
    expect((await call('POST', '/api/expenses/classify', { ids: [foreign], categoryId: mine.id })).status).toBe(404)
    expect((await rawRow(foreign))!.category_id).toBeNull()
  })

  it('アーカイブ済みのカテゴリ・エリア・タグは新規に選べないが、既に付いている値は編集で保てる', async () => {
    const cat = await mkCategory('古い')
    const tag = await mkTag('古いタグ')
    const e = await mkExpense({ categoryId: cat.id, areaId: VIENNA, tagIds: [tag.id] })
    await call('PUT', `/api/categories/${cat.id}/archive`, { archived: true })
    await call('PUT', `/api/tags/${tag.id}/archive`, { archived: true })
    await call('PUT', `/api/areas/${VIENNA}/archive`, { archived: true })
    expect((await call('POST', '/api/expenses', expenseBody({ categoryId: cat.id }))).status).toBe(400)
    const keep = await call('PUT', `/api/expenses/${e.id}`, { ...expenseBody({ id: e.id, categoryId: cat.id, areaId: VIENNA, tagIds: [tag.id] }), expectedVersion: 1 })
    expect(keep.status).toBe(200)
    // 解除しておく（他テストへ影響させない）
    await call('PUT', `/api/areas/${VIENNA}/archive`, { archived: false })
    await call('PUT', `/api/areas/${AT}/archive`, { archived: false })
  })
})

describe('分類マスタ API', () => {
  it('カテゴリ: 作成は冪等、色は自動で重複しにくく割り当て、名称重複は禁止（空白・大文字小文字・全角半角・アーカイブ済みも）', async () => {
    const id = uuid()
    const r1 = await call('POST', '/api/categories', { id, name: ' 食費 ' })
    expect(r1.status).toBe(201)
    const c1 = await json<Category>(r1)
    expect(c1).toMatchObject({ name: '食費', emoji: null, archivedAt: null })
    expect(CATEGORY_PALETTE as readonly string[]).toContain(c1.color)
    const again = await json<Category>(await call('POST', '/api/categories', { id, name: '食費' }))
    expect(again).toEqual(c1) // 再送は同じ結果
    const colors: string[] = []
    for (let i = 0; i < 4; i++) colors.push((await mkCategory(`カテゴリ${i}`)).color)
    expect(new Set([c1.color, ...colors]).size).toBe(5) // 未使用の色を優先
    await mkCategory('ABC')
    for (const dup of ['食費', '  食費', 'ＡＢＣ', 'abc']) {
      const res = await call('POST', '/api/categories', { id: uuid(), name: dup })
      expect(res.status, dup).toBe(409)
    }
    await call('PUT', `/api/categories/${c1.id}/archive`, { archived: true })
    expect((await call('POST', '/api/categories', { id: uuid(), name: '食費' })).status).toBe(409) // アーカイブ済みも重複不可
    expect((await call('POST', '/api/categories', { id: uuid(), name: '   ' })).status).toBe(400)
  })

  it('カテゴリ: 名称・絵文字・色の変更、並び替え、アーカイブ/解除。名称を変えても支出との紐付けは保たれる', async () => {
    const c = await mkCategory('食費', { emoji: '🍽️', color: '#AA0000' })
    expect(c).toMatchObject({ emoji: '🍽️', color: '#aa0000' })
    const d = await mkCategory('交通')
    const e = await mkExpense({ categoryId: c.id })
    const up = await json<Category>(await call('PUT', `/api/categories/${c.id}`, { name: '食事', emoji: null, color: '#00aa00' }))
    expect(up).toMatchObject({ name: '食事', emoji: null, color: '#00aa00' })
    expect((await getState()).expenses.find((x) => x.id === e.id)!.categoryId).toBe(c.id)
    expect((await call('PUT', `/api/categories/${d.id}`, { name: '食事' })).status).toBe(409)
    expect((await call('PUT', `/api/categories/${d.id}`, { name: '交通' })).status).toBe(200) // 自分自身は重複扱いにしない
    expect((await call('PUT', `/api/categories/${c.id}`, {})).status).toBe(400)
    expect((await call('PUT', `/api/categories/${uuid()}`, { name: 'x' })).status).toBe(404)

    expect((await call('PUT', '/api/categories/reorder', { ids: [d.id, c.id] })).status).toBe(200)
    expect((await getState()).categories.map((x) => x.id)).toEqual([d.id, c.id])
    expect((await call('PUT', '/api/categories/reorder', { ids: [d.id, uuid()] })).status).toBe(400)

    const arch = await json<Category>(await call('PUT', `/api/categories/${c.id}/archive`, { archived: true }))
    expect(arch.archivedAt).not.toBeNull()
    expect((await getState()).categories).toHaveLength(2) // 物理削除しない・過去の表示に残る
    expect((await json<Category>(await call('PUT', `/api/categories/${c.id}/archive`, { archived: false }))).archivedAt).toBeNull()
  })

  it('タグ: 作成・改名・アーカイブ。重複名は拒否。並び替え', async () => {
    const t = await mkTag('クリスマスマーケット')
    expect((await call('POST', '/api/tags', { id: uuid(), name: 'クリスマスマーケット' })).status).toBe(409)
    const t2 = await mkTag('お土産')
    expect((await json<Tag>(await call('PUT', `/api/tags/${t.id}`, { name: 'マーケット', emoji: '🎄' }))).name).toBe('マーケット')
    expect((await call('PUT', `/api/tags/${t.id}`, { name: 'お土産' })).status).toBe(409)
    await call('PUT', '/api/tags/reorder', { ids: [t2.id, t.id] })
    expect((await getState()).tags.map((x) => x.id)).toEqual([t2.id, t.id])
    expect((await json<Tag>(await call('PUT', `/api/tags/${t.id}/archive`, { archived: true }))).archivedAt).not.toBeNull()
  })

  it('エリア: 国と都市の作成（冪等）、共通・移動は旅行に1つ、重複名・親の検証', async () => {
    const countryId = uuid()
    const body = { id: countryId, kind: 'country', name: 'ハンガリー', flag: '🇭🇺' }
    const r = await call('POST', '/api/areas', body)
    expect(r.status).toBe(201)
    expect(await json<Area>(r)).toMatchObject({ kind: 'country', name: 'ハンガリー', flag: '🇭🇺', parentId: null })
    expect((await call('POST', '/api/areas', body)).status).toBe(201)
    expect((await getState()).areas.filter((a) => a.name === 'ハンガリー')).toHaveLength(1)
    const cityId = uuid()
    const city = await json<Area>(await call('POST', '/api/areas', { id: cityId, kind: 'city', parentId: countryId, name: 'ブダペスト' }))
    expect(city).toMatchObject({ kind: 'city', parentId: countryId, name: 'ブダペスト' })
    expect((await call('POST', '/api/areas', { id: uuid(), kind: 'city', parentId: countryId, name: 'ブダペスト' })).status).toBe(409)
    expect((await call('POST', '/api/areas', { id: uuid(), kind: 'country', name: 'ハンガリー', flag: '🇭🇺' })).status).toBe(409)
    expect((await call('POST', '/api/areas', { id: uuid(), kind: 'city', parentId: uuid(), name: 'どこか' })).status).toBe(400)
    expect((await call('POST', '/api/areas', { id: uuid(), kind: 'city', parentId: VIENNA, name: '区' })).status).toBe(400) // 親は国
    // 共通・移動はすでにあるので、新たに作らず既存を返す
    const common = await json<Area>(await call('POST', '/api/areas', { id: uuid(), kind: 'common' }))
    expect(common.id).toBe(COMMON)
    expect((await getState()).areas.filter((a) => a.kind === 'common')).toHaveLength(1)
  })

  it('エリア: 名称・国旗・補足の変更、並び替え（同じ階層のみ）、アーカイブの連動', async () => {
    const country = await json<Area>(await call('POST', '/api/areas', { id: uuid(), kind: 'country', name: 'ポーランド', flag: '🇵🇱' }))
    const c1 = await json<Area>(await call('POST', '/api/areas', { id: uuid(), kind: 'city', parentId: country.id, name: 'クラクフ' }))
    const c2 = await json<Area>(await call('POST', '/api/areas', { id: uuid(), kind: 'city', parentId: country.id, name: 'ワルシャワ' }))
    const up = await json<Area>(await call('PUT', `/api/areas/${c1.id}`, { name: 'クラコフ', note: '旧市街を含む' }))
    expect(up).toMatchObject({ name: 'クラコフ', note: '旧市街を含む' })
    expect((await call('PUT', `/api/areas/${c1.id}`, { name: 'ワルシャワ' })).status).toBe(409)
    expect((await call('PUT', '/api/areas/reorder', { ids: [c2.id, c1.id] })).status).toBe(200)
    expect((await getState()).areas.filter((a) => a.parentId === country.id).map((a) => a.id)).toEqual([c2.id, c1.id])
    expect((await call('PUT', '/api/areas/reorder', { ids: [c1.id, country.id] })).status).toBe(400) // 階層が違う

    // 国のアーカイブは都市にも波及し、都市の解除は国も解除する。支出のエリアは残る
    const e = await mkExpense({ categoryId: (await mkCategory()).id, areaId: c1.id })
    await call('PUT', `/api/areas/${country.id}/archive`, { archived: true })
    let s = await getState()
    expect(s.areas.filter((a) => a.id === country.id || a.parentId === country.id).every((a) => a.archivedAt)).toBe(true)
    expect(s.expenses.find((x) => x.id === e.id)!.areaId).toBe(c1.id)
    expect((await call('POST', '/api/areas', { id: uuid(), kind: 'city', parentId: country.id, name: '新規' })).status).toBe(400)
    await call('PUT', `/api/areas/${c1.id}/archive`, { archived: false })
    s = await getState()
    expect(s.areas.find((a) => a.id === country.id)!.archivedAt).toBeNull()
    expect(s.areas.find((a) => a.id === c1.id)!.archivedAt).toBeNull()
    expect(s.areas.find((a) => a.id === c2.id)!.archivedAt).not.toBeNull()
  })

  it('補足文つきのフュッセンなど初期エリアも名称変更できる（IDは不変）', async () => {
    const before = (await getState()).areas.find((a) => a.id === FUSSEN)!
    expect(before.note).toContain('ノイシュヴァンシュタイン')
    await call('PUT', `/api/areas/${FUSSEN}`, { note: '城周辺を含む' })
    expect((await getState()).areas.find((a) => a.id === FUSSEN)!).toMatchObject({ id: FUSSEN, note: '城周辺を含む' })
    await call('PUT', `/api/areas/${FUSSEN}`, { note: before.note })
  })

  it('未認証・CSRF なしでは分類APIも使えない', async () => {
    const targets: [string, string][] = [['POST', '/api/areas'], ['PUT', '/api/areas/reorder'], ['POST', '/api/categories'], ['PUT', `/api/categories/${uuid()}`], ['POST', '/api/tags'], ['POST', '/api/expenses/classify']]
    for (const [m, p] of targets) {
      const res = await app.request(`${BASE}${p}`, { method: m, headers: H, body: '{}' }, env)
      expect(res.status, `${m} ${p}`).toBe(401)
      const noCsrf = await app.request(`${BASE}${p}`, { method: m, headers: { 'content-type': 'application/json', cookie }, body: '{}' }, env)
      expect(noCsrf.status, `${m} ${p}`).toBe(403)
    }
  })
})

describe('一括分類 POST /api/expenses/classify', () => {
  const SETTLEMENT_COLS = ['payer_id', 'date', 'title', 'method', 'wallet_id', 'currency', 'amount', 'confirmed_jpy', 'shares', 'trip_id', 'created_at']

  it('対象だけ変わり、対象外は完全に不変。精算に関わる列は触らず version / updated_at は更新される', async () => {
    const cat = await mkCategory('食費')
    const other = await mkCategory('交通')
    const tag = await mkTag('keep')
    const target1 = await mkExpense({ categoryId: other.id, areaId: PRAGUE, tagIds: [tag.id], shares: { [A]: 60, [B]: 40 } })
    const target2 = await mkExpense({ categoryId: other.id, method: 'card', currency: 'JPY', amount: 999, confirmedJpy: null })
    const bystander = await mkExpense({ categoryId: other.id, areaId: PRAGUE, tagIds: [tag.id] })
    const beforeRows = new Map<string, Record<string, unknown>>()
    for (const e of [target1, target2, bystander]) beforeRows.set(e.id, (await rawRow(e.id))!)
    await new Promise((r) => setTimeout(r, 5))

    const res = await call('POST', '/api/expenses/classify', { ids: [target1.id, target2.id], areaId: VIENNA, categoryId: cat.id })
    expect(res.status).toBe(200)
    const out = (await json<{ expenses: Expense[] }>(res)).expenses
    expect(out.map((e) => e.id).sort()).toEqual([target1.id, target2.id].sort())
    for (const e of out) expect(e).toMatchObject({ areaId: VIENNA, categoryId: cat.id, version: 2 })

    for (const id of [target1.id, target2.id]) {
      const b = beforeRows.get(id)!
      const a = (await rawRow(id))!
      for (const col of SETTLEMENT_COLS) expect(a[col], col).toEqual(b[col])
      expect(a.version).toBe(2)
      expect(a.updated_at).not.toBe(b.updated_at)
    }
    // タグは触っていない
    expect((await getState()).expenses.find((e) => e.id === target1.id)!.tagIds).toEqual([tag.id])
    // 対象外は一切変わらない
    expect(await rawRow(bystander.id)).toEqual(beforeRows.get(bystander.id))
  })

  it('指定しなかった項目は変わらない（カテゴリだけ指定してもエリアは維持、エリアは null で解除）', async () => {
    const c1 = await mkCategory('a')
    const c2 = await mkCategory('b')
    const e = await mkExpense({ categoryId: c1.id, areaId: PRAGUE })
    await call('POST', '/api/expenses/classify', { ids: [e.id], categoryId: c2.id })
    expect((await getState()).expenses[0]).toMatchObject({ categoryId: c2.id, areaId: PRAGUE })
    await call('POST', '/api/expenses/classify', { ids: [e.id], areaId: null })
    expect((await getState()).expenses[0]).toMatchObject({ categoryId: c2.id, areaId: null })
    await call('POST', '/api/expenses/classify', { ids: [e.id], areaId: COMMON })
    expect((await getState()).expenses[0].areaId).toBe(COMMON)
  })

  it('タグ追加は既存のタグを残し、解除は指定タグだけ外す。重複付与しない。last_used_at が更新される', async () => {
    const cat = await mkCategory()
    const t1 = await mkTag('t1')
    const t2 = await mkTag('t2')
    const t3 = await mkTag('t3')
    const e1 = await mkExpense({ categoryId: cat.id, tagIds: [t1.id] })
    const e2 = await mkExpense({ categoryId: cat.id })
    expect((await getState()).tags.find((t) => t.id === t2.id)!.lastUsedAt).toBeNull()
    await call('POST', '/api/expenses/classify', { ids: [e1.id, e2.id], addTagIds: [t1.id, t2.id] })
    let s = await getState()
    expect(s.expenses.find((e) => e.id === e1.id)!.tagIds.sort()).toEqual([t1.id, t2.id].sort())
    expect(s.expenses.find((e) => e.id === e2.id)!.tagIds.sort()).toEqual([t1.id, t2.id].sort())
    expect(s.tags.find((t) => t.id === t2.id)!.lastUsedAt).not.toBeNull()
    expect(s.tags.find((t) => t.id === t3.id)!.lastUsedAt).toBeNull()
    await call('POST', '/api/expenses/classify', { ids: [e1.id, e2.id], addTagIds: [t3.id], removeTagIds: [t1.id] })
    s = await getState()
    expect(s.expenses.find((e) => e.id === e1.id)!.tagIds.sort()).toEqual([t2.id, t3.id].sort())
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM expense_tags').bind().first<{ n: number }>()
    expect(n?.n).toBe(4)
    expect((await call('POST', '/api/expenses/classify', { ids: [e1.id], addTagIds: [t1.id], removeTagIds: [t1.id] })).status).toBe(400)
  })

  it('不正な指定は全体を拒否して何も変えない（存在しないID・アーカイブ済み・空の指定）', async () => {
    const cat = await mkCategory()
    const archived = await mkCategory('古い')
    await call('PUT', `/api/categories/${archived.id}/archive`, { archived: true })
    const e = await mkExpense({ categoryId: cat.id })
    const before = await rawRow(e.id)
    const bad: Record<string, unknown>[] = [
      { ids: [e.id, uuid()], categoryId: cat.id },
      { ids: [e.id], categoryId: uuid() },
      { ids: [e.id], areaId: uuid() },
      { ids: [e.id], addTagIds: [uuid()] },
      { ids: [e.id], categoryId: archived.id },
      { ids: [e.id] },
      { ids: [], categoryId: cat.id },
    ]
    for (const b of bad) expect((await call('POST', '/api/expenses/classify', b)).status >= 400, JSON.stringify(b)).toBe(true)
    expect(await rawRow(e.id)).toEqual(before)
  })

  it('大量の支出（IN句の分割をまたぐ件数）でも一括で分類できる', async () => {
    const ids: string[] = []
    for (let i = 0; i < 95; i++) ids.push(await insertLegacyExpense({ amount: 100 + i }))
    const cat = await mkCategory()
    const tag = await mkTag('まとめて')
    const res = await call('POST', '/api/expenses/classify', { ids, areaId: VIENNA, categoryId: cat.id, addTagIds: [tag.id] })
    expect(res.status).toBe(200)
    expect((await json<{ expenses: Expense[] }>(res)).expenses).toHaveLength(95)
    const s = await getState()
    expect(s.expenses.every((e) => e.areaId === VIENNA && e.categoryId === cat.id && e.tagIds.length === 1 && e.version === 2)).toBe(true)
  })

  it('分類の変更で精算結果（summarize）は変わらない。分類変更後に古い版で編集すると競合になる', async () => {
    const cat = await mkCategory()
    await mkExchange(30000, 20000)
    await mkExchange(36000, 20000)
    const e1 = await mkExpense({ categoryId: cat.id, amount: 10000, shares: { [A]: 60, [B]: 40 } })
    const e2 = await mkExpense({ categoryId: cat.id, method: 'card', currency: 'EUR', amount: 2000, confirmedJpy: 3400, payerId: B })
    const before = summarize(await getState())
    const tag = await mkTag('x')
    await call('POST', '/api/expenses/classify', { ids: [e1.id, e2.id], areaId: PRAGUE, addTagIds: [tag.id] })
    const after = summarize(await getState())
    expect(after.firm).toEqual(before.firm)
    expect(after.withProvisional).toEqual(before.withProvisional)
    expect(after.views.map((v) => v.conv)).toEqual(before.views.map((v) => v.conv))
    // version が上がっているので、古い版での編集は 409（楽観ロックと整合）
    const stale = await call('PUT', `/api/expenses/${e1.id}`, { ...expenseBody({ id: e1.id, categoryId: cat.id }), expectedVersion: 1 })
    expect(stale.status).toBe(409)
  })

  it('確定入力など他のAPIは分類を変えない', async () => {
    const cat = await mkCategory()
    const tag = await mkTag('t')
    const e = await mkExpense({ categoryId: cat.id, areaId: VIENNA, tagIds: [tag.id], method: 'card', currency: 'EUR', amount: 1000 })
    const r = await call('PUT', `/api/expenses/${e.id}/confirm`, { confirmedJpy: 1700, expectedVersion: 1 })
    expect(await json<Expense>(r)).toMatchObject({ confirmedJpy: 1700, categoryId: cat.id, areaId: VIENNA, tagIds: [tag.id] })
  })
})
