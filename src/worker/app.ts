import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1'
import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { secureHeaders } from 'hono/secure-headers'
import type { ZodType } from 'zod'
import {
  confirmInputSchema,
  exchangeInputSchema,
  expenseInputSchema,
  foreignCurrencySchema,
  loginSchema,
  memberInputSchema,
  rateInputSchema,
  tripInputSchema,
  validateShares,
  walletInputSchema,
  walletRenameSchema,
} from '../shared/schemas'
import { conditionTags, isKotId, pickKot, type KotCollection, type KotDraw } from '../shared/kot'
import type { AppState, Exchange, Expense, PayMethod } from '../shared/types'
import { checkPasscode, SESSION_MAX_AGE_SEC, signSession, verifySession } from './auth'
import * as t from './db/schema'

export interface Env {
  DB: D1Database
  PASSCODE: string
  SESSION_SECRET: string
}

type AppContext = Context<{ Bindings: Env }>

class ApiError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 422 | 500,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}

const CSRF_HEADER = 'x-requested-with'
const CSRF_VALUE = 'tabiwari'

function cookieName(c: AppContext): string {
  return new URL(c.req.url).protocol === 'https:' ? '__Host-tw_session' : 'tw_session'
}

async function parse<T>(c: AppContext, schema: ZodType<T>): Promise<T> {
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    throw new ApiError(400, 'BAD_JSON', 'リクエストの形式が不正です')
  }
  const r = schema.safeParse(body)
  if (!r.success) {
    const msg = r.error.issues[0]?.message ?? '入力が不正です'
    throw new ApiError(400, 'VALIDATION', msg)
  }
  return r.data
}

function rowToExpense(r: typeof t.expenses.$inferSelect): Expense {
  return {
    id: r.id,
    payerId: r.payerId,
    date: r.date,
    title: r.title,
    method: r.method,
    walletId: r.walletId,
    currency: r.currency,
    amount: r.amount,
    confirmedJpy: r.confirmedJpy,
    shares: JSON.parse(r.shares) as Record<string, number>,
    version: r.version,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }
}

function rowToExchange(r: typeof t.exchanges.$inferSelect): Exchange {
  return {
    id: r.id,
    ownerId: r.ownerId,
    date: r.date,
    jpyPaid: r.jpyPaid,
    foreignAmount: r.foreignAmount,
    currency: r.currency,
    sourceWalletId: r.sourceWalletId,
    memo: r.memo,
    version: r.version,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }
}

/**
 * 新しい支出に対するコットの抽選と保存。
 * - 抽選するのは「このリクエストで支出が新規に作られたとき」だけ（再送・既存支出への遡及抽選はしない）
 * - expense_id の UNIQUE 制約で、同時に呼ばれても 1 支出につき最大 1 件
 * - 再送で既に抽選済みなら、その結果を fresh: false で返す（クライアントは再演しない）
 */
async function drawKot(
  db: DrizzleD1Database,
  expenseId: string,
  created: boolean,
  method: PayMethod,
  localHour: number | undefined,
  rng: () => number,
): Promise<KotDraw | undefined> {
  const existing = async (): Promise<KotDraw | undefined> => {
    const row = (await db.select().from(t.kotDraws).where(eq(t.kotDraws.expenseId, expenseId)))[0]
    return row && isKotId(row.effectId) ? { effectId: row.effectId, fresh: false, firstTime: false } : undefined
  }
  if (!created) return existing()

  const recentRows = await db.select({ effectId: t.kotDraws.effectId }).from(t.kotDraws).orderBy(desc(t.kotDraws.seq)).limit(3)
  const recent = recentRows.map((r) => r.effectId).reverse() // 古い順
  const effect = pickKot(recent, conditionTags(method, localHour), rng)
  const ins = await db
    .insert(t.kotDraws)
    .values({ expenseId, effectId: effect.id, createdAt: new Date().toISOString() })
    .onConflictDoNothing()
    .returning({ seq: t.kotDraws.seq })
  if (ins.length === 0) return existing()
  const first = (await db.select({ seq: sql<number>`min(${t.kotDraws.seq})` }).from(t.kotDraws).where(eq(t.kotDraws.effectId, effect.id)))[0]
  return { effectId: effect.id, fresh: true, firstTime: Number(first?.seq) === ins[0].seq }
}

export function createApp(opts: { rng?: () => number } = {}) {
  const rng = opts.rng ?? Math.random
  const app = new Hono<{ Bindings: Env }>()

  app.onError((err, c) => {
    if (err instanceof ApiError) {
      return c.json({ error: { code: err.code, message: err.message } }, err.status)
    }
    // 秘密情報や入力内容をログに出さない（メッセージのみ）
    console.error('unhandled error:', err instanceof Error ? err.message : 'unknown')
    return c.json({ error: { code: 'INTERNAL', message: 'サーバーエラーが発生しました' } }, 500)
  })

  app.use('/api/*', secureHeaders())
  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    const m = c.req.method
    if (m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS') {
      // CSRF対策: SameSite=Strict に加え、カスタムヘッダーと Origin の一致を要求する
      if (c.req.header(CSRF_HEADER) !== CSRF_VALUE) throw new ApiError(403, 'CSRF', '不正なリクエストです')
      const origin = c.req.header('origin')
      if (origin && new URL(origin).host !== new URL(c.req.url).host) {
        throw new ApiError(403, 'CSRF', '不正なリクエストです')
      }
    }
    await next()
  })

  app.post('/api/login', async (c) => {
    const { passcode } = await parse(c, loginSchema)
    if (!c.env.PASSCODE || !c.env.SESSION_SECRET) {
      throw new ApiError(500, 'NOT_CONFIGURED', 'サーバーの認証設定が未完了です')
    }
    const ok = await checkPasscode(passcode, c.env.PASSCODE, c.env.SESSION_SECRET)
    if (!ok) {
      await new Promise((r) => setTimeout(r, 600))
      throw new ApiError(401, 'BAD_PASSCODE', 'パスコードが違います')
    }
    const token = await signSession(c.env.SESSION_SECRET)
    setCookie(c, cookieName(c), token, {
      httpOnly: true,
      secure: new URL(c.req.url).protocol === 'https:',
      sameSite: 'Strict',
      path: '/',
      maxAge: SESSION_MAX_AGE_SEC,
    })
    return c.json({ ok: true })
  })

  app.post('/api/logout', (c) => {
    deleteCookie(c, cookieName(c), { path: '/', secure: new URL(c.req.url).protocol === 'https:' })
    return c.json({ ok: true })
  })

  // 以降はすべて認証必須
  app.use('/api/*', async (c, next) => {
    const ok = c.env.SESSION_SECRET && (await verifySession(c.env.SESSION_SECRET, getCookie(c, cookieName(c))))
    if (!ok) throw new ApiError(401, 'UNAUTHORIZED', '認証が必要です')
    await next()
  })

  async function loadTrip(c: AppContext) {
    const db = drizzle(c.env.DB)
    const trip = (await db.select().from(t.trips).limit(1))[0]
    if (!trip) throw new ApiError(500, 'NO_TRIP', '旅行データが初期化されていません')
    const members = await db.select().from(t.members).where(eq(t.members.tripId, trip.id)).orderBy(asc(t.members.sortOrder))
    return { db, trip, members }
  }

  app.get('/api/session', (c) => c.json({ ok: true }))

  app.get('/api/state', async (c) => {
    const { db, trip, members } = await loadTrip(c)
    const [ex, xc, rates, walletRows] = await Promise.all([
      db.select().from(t.expenses).where(eq(t.expenses.tripId, trip.id)).orderBy(asc(t.expenses.date), asc(t.expenses.createdAt)),
      db.select().from(t.exchanges).where(eq(t.exchanges.tripId, trip.id)).orderBy(asc(t.exchanges.date), asc(t.exchanges.createdAt)),
      db.select().from(t.rateSettings).where(eq(t.rateSettings.tripId, trip.id)),
      db.select().from(t.wallets).where(eq(t.wallets.tripId, trip.id)).orderBy(asc(t.wallets.sortOrder), asc(t.wallets.createdAt)),
    ])
    const state: AppState = {
      trip: { id: trip.id, name: trip.name },
      members: members.map((m) => ({ id: m.id, name: m.name, sortOrder: m.sortOrder })),
      wallets: walletRows.map((w) => ({ id: w.id, name: w.name, sortOrder: w.sortOrder })),
      expenses: ex.map(rowToExpense),
      exchanges: xc.map(rowToExchange),
      rates: rates.map((r) => ({ currency: r.currency, rateMicro: r.rateMicro })),
    }
    return c.json(state)
  })

  /** ふたりで共有するコット図鑑。発見した演出と回数だけを返す（支出の内容は含まない） */
  app.get('/api/kot', async (c) => {
    const db = drizzle(c.env.DB)
    const rows = await db
      .select({ effectId: t.kotDraws.effectId, count: sql<number>`count(*)` })
      .from(t.kotDraws)
      .groupBy(t.kotDraws.effectId)
    const found = rows.filter((r) => isKotId(r.effectId)).map((r) => ({ effectId: r.effectId, count: Number(r.count) }))
    return c.json({ found } satisfies KotCollection)
  })

  app.put('/api/trip', async (c) => {
    const { name } = await parse(c, tripInputSchema)
    const { db, trip } = await loadTrip(c)
    await db.update(t.trips).set({ name }).where(eq(t.trips.id, trip.id))
    return c.json({ ok: true })
  })

  app.put('/api/members/:id', async (c) => {
    const { name } = await parse(c, memberInputSchema)
    const { db, trip } = await loadTrip(c)
    const r = await db
      .update(t.members)
      .set({ name })
      .where(and(eq(t.members.id, c.req.param('id')), eq(t.members.tripId, trip.id)))
      .returning({ id: t.members.id })
    if (r.length === 0) throw new ApiError(404, 'NOT_FOUND', 'メンバーが見つかりません')
    return c.json({ ok: true })
  })

  app.put('/api/rates/:currency', async (c) => {
    const cur = foreignCurrencySchema.safeParse(c.req.param('currency'))
    if (!cur.success) throw new ApiError(400, 'VALIDATION', '通貨が不正です')
    const { rateMicro } = await parse(c, rateInputSchema)
    const { db, trip } = await loadTrip(c)
    if (rateMicro === null) {
      await db.delete(t.rateSettings).where(and(eq(t.rateSettings.tripId, trip.id), eq(t.rateSettings.currency, cur.data)))
    } else {
      await db
        .insert(t.rateSettings)
        .values({ tripId: trip.id, currency: cur.data, rateMicro })
        .onConflictDoUpdate({ target: [t.rateSettings.tripId, t.rateSettings.currency], set: { rateMicro } })
    }
    return c.json({ ok: true })
  })

  // ---- 外貨ウォレット ----

  app.post('/api/wallets', async (c) => {
    const input = await parse(c, walletInputSchema)
    const { db, trip } = await loadTrip(c)
    const existing = await db.select({ id: t.wallets.id }).from(t.wallets).where(eq(t.wallets.tripId, trip.id))
    // クライアント生成のIDで冪等化（再送しても増えない）
    await db
      .insert(t.wallets)
      .values({ id: input.id, tripId: trip.id, name: input.name, sortOrder: existing.length, createdAt: new Date().toISOString() })
      .onConflictDoNothing()
    const row = (await db.select().from(t.wallets).where(and(eq(t.wallets.id, input.id), eq(t.wallets.tripId, trip.id))))[0]
    if (!row) throw new ApiError(409, 'ID_CONFLICT', 'IDが重複しています')
    return c.json({ id: row.id, name: row.name, sortOrder: row.sortOrder }, 201)
  })

  app.put('/api/wallets/:id', async (c) => {
    const { name } = await parse(c, walletRenameSchema)
    const { db, trip } = await loadTrip(c)
    const r = await db
      .update(t.wallets)
      .set({ name })
      .where(and(eq(t.wallets.id, c.req.param('id')), eq(t.wallets.tripId, trip.id)))
      .returning({ id: t.wallets.id })
    if (r.length === 0) throw new ApiError(404, 'NOT_FOUND', 'ウォレットが見つかりません')
    return c.json({ ok: true })
  })

  app.delete('/api/wallets/:id', async (c) => {
    const { db, trip } = await loadTrip(c)
    const id = c.req.param('id')
    // 支出・両替で使われているウォレットは消せない（換算の根拠が失われるため）
    const [usedByExpense, usedByExchange] = await Promise.all([
      db.select({ id: t.expenses.id }).from(t.expenses).where(eq(t.expenses.walletId, id)).limit(1),
      db.select({ id: t.exchanges.id }).from(t.exchanges).where(eq(t.exchanges.sourceWalletId, id)).limit(1),
    ])
    if (usedByExpense.length > 0 || usedByExchange.length > 0) {
      throw new ApiError(409, 'IN_USE', 'このウォレットは支出または両替で使われているため削除できません')
    }
    await db.delete(t.wallets).where(and(eq(t.wallets.id, id), eq(t.wallets.tripId, trip.id)))
    return c.json({ ok: true })
  })

  async function assertWalletInTrip(c: AppContext, tripId: string, walletId: string) {
    const w = (await drizzle(c.env.DB).select({ id: t.wallets.id }).from(t.wallets).where(and(eq(t.wallets.id, walletId), eq(t.wallets.tripId, tripId))))[0]
    if (!w) throw new ApiError(400, 'VALIDATION', 'ウォレットが見つかりません')
  }

  // ---- 支出 ----

  async function normalizeExpense(
    c: AppContext,
    tripId: string,
    input: ReturnType<typeof expenseInputSchema.parse>,
    memberIds: string[],
  ) {
    if (!memberIds.includes(input.payerId)) throw new ApiError(400, 'VALIDATION', '支払者が不正です')
    const shareErr = validateShares(input.shares, memberIds)
    if (shareErr) throw new ApiError(400, 'VALIDATION', shareErr)
    // ウォレットは method が wallet のときだけ指定でき、必須
    if (input.method === 'wallet') {
      if (!input.walletId) throw new ApiError(400, 'VALIDATION', '外貨ウォレットを選択してください')
      await assertWalletInTrip(c, tripId, input.walletId)
    }
    const walletId = input.method === 'wallet' ? input.walletId : null
    // 確定日本円金額は「外貨のカード払い（請求額）」と「外貨ウォレット払い（自動両替の実額）」のみ有効。それ以外は常に null
    const canConfirm = (input.method === 'card' || input.method === 'wallet') && input.currency !== 'JPY'
    return { ...input, walletId, confirmedJpy: canConfirm ? input.confirmedJpy : null }
  }

  app.post('/api/expenses', async (c) => {
    const input = await parse(c, expenseInputSchema)
    const { db, trip, members } = await loadTrip(c)
    const v = await normalizeExpense(c, trip.id, input, members.map((m) => m.id))
    const now = new Date().toISOString()
    // クライアント生成のIDで冪等化: 再送されても二重登録されない
    const inserted = await db
      .insert(t.expenses)
      .values({
        id: v.id,
        tripId: trip.id,
        payerId: v.payerId,
        date: v.date,
        title: v.title.trim(),
        method: v.method,
        walletId: v.walletId,
        currency: v.currency,
        amount: v.amount,
        confirmedJpy: v.confirmedJpy,
        shares: JSON.stringify(v.shares),
        version: 1,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: t.expenses.id })
    const row = (await db.select().from(t.expenses).where(and(eq(t.expenses.id, v.id), eq(t.expenses.tripId, trip.id))))[0]
    if (!row) throw new ApiError(409, 'ID_CONFLICT', 'IDが重複しています')
    // 演出（コット）は付加機能。失敗しても支出の保存結果はそのまま 201 で返し、再送や失敗表示を起こさない
    let kot: KotDraw | undefined
    try {
      kot = await drawKot(db, v.id, inserted.length > 0, v.method, input.localHour, rng)
    } catch (e) {
      console.error('kot draw failed:', e instanceof Error ? e.message : 'unknown')
    }
    return c.json({ ...rowToExpense(row), ...(kot ? { kot } : {}) }, 201)
  })

  app.put('/api/expenses/:id', async (c) => {
    const input = await parse(c, expenseInputSchema)
    const id = c.req.param('id')
    if (input.id !== id) throw new ApiError(400, 'VALIDATION', 'IDが一致しません')
    if (input.expectedVersion === undefined) throw new ApiError(400, 'VALIDATION', 'バージョンが必要です')
    const { db, trip, members } = await loadTrip(c)
    const v = await normalizeExpense(c, trip.id, input, members.map((m) => m.id))
    const cur = (await db.select().from(t.expenses).where(and(eq(t.expenses.id, id), eq(t.expenses.tripId, trip.id))))[0]
    if (!cur) throw new ApiError(404, 'NOT_FOUND', '支出が見つかりません（削除された可能性があります）')
    if (cur.version !== input.expectedVersion) {
      throw new ApiError(409, 'CONFLICT', '他の端末で更新されています。最新の内容を読み込んでください')
    }
    const keyChanged =
      cur.amount !== v.amount || cur.currency !== v.currency || cur.payerId !== v.payerId || cur.method !== v.method
    if (keyChanged && cur.confirmedJpy !== null && v.confirmedJpy === cur.confirmedJpy) {
      throw new ApiError(422, 'RECONFIRM_REQUIRED', '金額・通貨・支払者・支払い方法を変更したため、確定日本円金額を再入力するか空欄にしてください')
    }
    const r = await db
      .update(t.expenses)
      .set({
        payerId: v.payerId,
        date: v.date,
        title: v.title.trim(),
        method: v.method,
        walletId: v.walletId,
        currency: v.currency,
        amount: v.amount,
        confirmedJpy: v.confirmedJpy,
        shares: JSON.stringify(v.shares),
        version: cur.version + 1,
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(t.expenses.id, id), eq(t.expenses.version, cur.version)))
      .returning()
    if (r.length === 0) throw new ApiError(409, 'CONFLICT', '他の端末で更新されています。最新の内容を読み込んでください')
    return c.json(rowToExpense(r[0]))
  })

  /** 確定日本円金額だけを更新（未確定一覧からの連続入力用）。null で取り消し。 */
  app.put('/api/expenses/:id/confirm', async (c) => {
    const input = await parse(c, confirmInputSchema)
    const id = c.req.param('id')
    const { db, trip } = await loadTrip(c)
    const cur = (await db.select().from(t.expenses).where(and(eq(t.expenses.id, id), eq(t.expenses.tripId, trip.id))))[0]
    if (!cur) throw new ApiError(404, 'NOT_FOUND', '支出が見つかりません（削除された可能性があります）')
    if (cur.method === 'cash' || cur.currency === 'JPY') {
      throw new ApiError(422, 'NOT_CONFIRMABLE', '外貨のカード払い・外貨ウォレット払いのみ確定額を入力できます')
    }
    if (cur.version !== input.expectedVersion) {
      throw new ApiError(409, 'CONFLICT', '他の端末で更新されています。最新の内容を読み込んでください')
    }
    const r = await db
      .update(t.expenses)
      .set({ confirmedJpy: input.confirmedJpy, version: cur.version + 1, updatedAt: new Date().toISOString() })
      .where(and(eq(t.expenses.id, id), eq(t.expenses.version, cur.version)))
      .returning()
    if (r.length === 0) throw new ApiError(409, 'CONFLICT', '他の端末で更新されています。最新の内容を読み込んでください')
    return c.json(rowToExpense(r[0]))
  })

  app.delete('/api/expenses/:id', async (c) => {
    const { db, trip } = await loadTrip(c)
    const id = c.req.param('id')
    const ev = c.req.query('v')
    const cond = [eq(t.expenses.id, id), eq(t.expenses.tripId, trip.id)]
    if (ev !== undefined) {
      const n = Number(ev)
      if (!Number.isInteger(n)) throw new ApiError(400, 'VALIDATION', 'バージョンが不正です')
      cond.push(eq(t.expenses.version, n))
    }
    const r = await db.delete(t.expenses).where(and(...cond)).returning({ id: t.expenses.id })
    if (r.length === 0) {
      const exists = (await db.select({ id: t.expenses.id }).from(t.expenses).where(eq(t.expenses.id, id)))[0]
      // 既に削除済みなら成功扱い（再試行の冪等性）
      if (!exists) return c.json({ ok: true })
      throw new ApiError(409, 'CONFLICT', '他の端末で更新されています。最新の内容を読み込んでください')
    }
    return c.json({ ok: true })
  })

  // ---- 両替 ----

  app.post('/api/exchanges', async (c) => {
    const input = await parse(c, exchangeInputSchema)
    const { db, trip, members } = await loadTrip(c)
    if (!members.some((m) => m.id === input.ownerId)) throw new ApiError(400, 'VALIDATION', '所有者が不正です')
    if (input.sourceWalletId) await assertWalletInTrip(c, trip.id, input.sourceWalletId)
    const now = new Date().toISOString()
    await db
      .insert(t.exchanges)
      .values({
        id: input.id,
        tripId: trip.id,
        ownerId: input.ownerId,
        date: input.date,
        jpyPaid: input.jpyPaid,
        foreignAmount: input.foreignAmount,
        currency: input.currency,
        sourceWalletId: input.sourceWalletId,
        memo: input.memo.trim(),
        version: 1,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
    const row = (await db.select().from(t.exchanges).where(and(eq(t.exchanges.id, input.id), eq(t.exchanges.tripId, trip.id))))[0]
    if (!row) throw new ApiError(409, 'ID_CONFLICT', 'IDが重複しています')
    return c.json(rowToExchange(row), 201)
  })

  app.put('/api/exchanges/:id', async (c) => {
    const input = await parse(c, exchangeInputSchema)
    const id = c.req.param('id')
    if (input.id !== id) throw new ApiError(400, 'VALIDATION', 'IDが一致しません')
    if (input.expectedVersion === undefined) throw new ApiError(400, 'VALIDATION', 'バージョンが必要です')
    const { db, trip, members } = await loadTrip(c)
    if (!members.some((m) => m.id === input.ownerId)) throw new ApiError(400, 'VALIDATION', '所有者が不正です')
    if (input.sourceWalletId) await assertWalletInTrip(c, trip.id, input.sourceWalletId)
    const cur = (await db.select().from(t.exchanges).where(and(eq(t.exchanges.id, id), eq(t.exchanges.tripId, trip.id))))[0]
    if (!cur) throw new ApiError(404, 'NOT_FOUND', '両替履歴が見つかりません（削除された可能性があります）')
    if (cur.version !== input.expectedVersion) {
      throw new ApiError(409, 'CONFLICT', '他の端末で更新されています。最新の内容を読み込んでください')
    }
    const r = await db
      .update(t.exchanges)
      .set({
        ownerId: input.ownerId,
        date: input.date,
        jpyPaid: input.jpyPaid,
        foreignAmount: input.foreignAmount,
        currency: input.currency,
        sourceWalletId: input.sourceWalletId,
        memo: input.memo.trim(),
        version: cur.version + 1,
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(t.exchanges.id, id), eq(t.exchanges.version, cur.version)))
      .returning()
    if (r.length === 0) throw new ApiError(409, 'CONFLICT', '他の端末で更新されています。最新の内容を読み込んでください')
    return c.json(rowToExchange(r[0]))
  })

  app.delete('/api/exchanges/:id', async (c) => {
    const { db, trip } = await loadTrip(c)
    const id = c.req.param('id')
    const ev = c.req.query('v')
    const cond = [eq(t.exchanges.id, id), eq(t.exchanges.tripId, trip.id)]
    if (ev !== undefined) {
      const n = Number(ev)
      if (!Number.isInteger(n)) throw new ApiError(400, 'VALIDATION', 'バージョンが不正です')
      cond.push(eq(t.exchanges.version, n))
    }
    const r = await db.delete(t.exchanges).where(and(...cond)).returning({ id: t.exchanges.id })
    if (r.length === 0) {
      const exists = (await db.select({ id: t.exchanges.id }).from(t.exchanges).where(eq(t.exchanges.id, id)))[0]
      if (!exists) return c.json({ ok: true })
      throw new ApiError(409, 'CONFLICT', '他の端末で更新されています。最新の内容を読み込んでください')
    }
    return c.json({ ok: true })
  })

  app.notFound((c) => c.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404))

  return app
}
