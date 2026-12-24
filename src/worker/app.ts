import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1'
import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { secureHeaders } from 'hono/secure-headers'
import type { ZodType } from 'zod'
import {
  archiveSchema,
  areaInputSchema,
  areaUpdateSchema,
  categoryInputSchema,
  categoryUpdateSchema,
  classifyInputSchema,
  confirmInputSchema,
  exchangeInputSchema,
  expenseInputSchema,
  kotSeenSchema,
  foreignCurrencySchema,
  loginSchema,
  memberInputSchema,
  rateInputSchema,
  reorderSchema,
  tagInputSchema,
  tagUpdateSchema,
  tripInputSchema,
  validateShares,
  walletInputSchema,
  walletRenameSchema,
} from '../shared/schemas'
import { COMMON_AREA_FLAG, COMMON_AREA_NAME, nameKey, pickCategoryColor } from '../shared/classification'
import { conditionTags, isKotId, pickKot, type KotCollection, type KotDraw, type KotFound } from '../shared/kot'
import {
  deviceInputSchema,
  notificationReadSchema,
  parsePushPrefs,
  pushTestInputSchema,
  subscribeInputSchema,
  unsubscribeInputSchema,
  type NotificationItem,
  type NotificationList,
  type PushConfig,
  type PushDevice,
} from '../shared/push'
import { reactionText, type Reaction } from '../shared/reactions'
import { milestoneText, type MilestoneItem, type MilestoneList, type MilestoneMeta } from '../shared/milestones'
import type { Area, AppState, Category, Expense, PayMethod, Tag } from '../shared/types'
import { checkPasscode, SESSION_MAX_AGE_SEC, signSession, verifySession } from './auth'
import * as t from './db/schema'
import {
  actorOf,
  chooseReaction,
  isNotifiableChange,
  loadSnapshot,
  localParts,
  notifyExpenseEvent,
  notifySettlementIfCompleted,
  remainingBefore,
  sendTestPush,
  vapidFrom,
  type NotifyDeps,
  type PushEnv,
  type TripLite,
} from './notify'
import { backfillKot } from './kotBackfill'
import { evaluateMilestones } from './milestones'
import { rowToExchange, rowToExpense } from './rows'
import { b64urlDecode, isAllowedPushEndpoint } from './webpush'

export interface Env extends PushEnv {
  DB: D1Database
  PASSCODE: string
  SESSION_SECRET: string
}

/** POST /api/expenses の kot（ひとこと付き） */
type KotDrawOut = KotDraw & { message?: { id: string; text: string } }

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

function rowToArea(r: typeof t.areas.$inferSelect): Area {
  return {
    id: r.id,
    kind: r.kind,
    parentId: r.parentId,
    name: r.name,
    flag: r.flag,
    note: r.note,
    sortOrder: r.sortOrder,
    archivedAt: r.archivedAt,
  }
}

function rowToCategory(r: typeof t.categories.$inferSelect): Category {
  return { id: r.id, name: r.name, emoji: r.emoji, color: r.color, sortOrder: r.sortOrder, archivedAt: r.archivedAt }
}

function rowToTag(r: typeof t.tags.$inferSelect): Tag {
  return { id: r.id, name: r.name, emoji: r.emoji, sortOrder: r.sortOrder, archivedAt: r.archivedAt, lastUsedAt: r.lastUsedAt }
}

/** event_key `milestone:${key}:${memberId}` からマイルストーンのキーを取り出す（キー自体に ':' を含む） */
function milestoneKeyOf(eventKey: string): string | null {
  if (!eventKey.startsWith('milestone:')) return null
  const rest = eventKey.slice('milestone:'.length)
  const i = rest.lastIndexOf(':')
  return i > 0 ? rest.slice(0, i) : null
}

/** D1 は 1 クエリの束縛変数が 100 個までなので、IN 句は分割する */
function chunk<T>(xs: T[], n = 40): T[][] {
  const out: T[][] = []
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n))
  return out
}

/** 旅行内の支出ID → タグID（タグの並び順）。旅行全体を一度に引く */
async function tagIdMap(db: DrizzleD1Database, tripId: string): Promise<Map<string, string[]>> {
  const rows = await db
    .select({ expenseId: t.expenseTags.expenseId, tagId: t.expenseTags.tagId })
    .from(t.expenseTags)
    .innerJoin(t.tags, eq(t.tags.id, t.expenseTags.tagId))
    .where(eq(t.tags.tripId, tripId))
    .orderBy(asc(t.tags.sortOrder), asc(t.tags.createdAt), asc(t.tags.id))
  const m = new Map<string, string[]>()
  for (const r of rows) m.set(r.expenseId, [...(m.get(r.expenseId) ?? []), r.tagId])
  return m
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
  extra: { message: Reaction | null; areaId: string | null; localDate?: string },
): Promise<KotDrawOut | undefined> {
  const existing = async (): Promise<KotDrawOut | undefined> => {
    const row = (await db.select().from(t.kotDraws).where(eq(t.kotDraws.expenseId, expenseId)))[0]
    if (!row || !isKotId(row.effectId)) return undefined
    const text = row.messageId ? reactionText(row.messageId) : null
    return { effectId: row.effectId, fresh: false, firstTime: false, ...(row.messageId && text ? { message: { id: row.messageId, text } } : {}) }
  }
  if (!created) return existing()

  const recentRows = await db.select({ effectId: t.kotDraws.effectId }).from(t.kotDraws).orderBy(desc(t.kotDraws.seq)).limit(3)
  const recent = recentRows.map((r) => r.effectId).reverse() // 古い順
  const effect = pickKot(recent, conditionTags(method, localHour, extra.localDate), rng)
  const ins = await db
    .insert(t.kotDraws)
    .values({
      expenseId,
      effectId: effect.id,
      createdAt: new Date().toISOString(),
      messageId: extra.message?.id ?? null,
      areaId: extra.areaId,
    })
    .onConflictDoNothing()
    .returning({ seq: t.kotDraws.seq })
  if (ins.length === 0) return existing()
  const first = (await db.select({ seq: sql<number>`min(${t.kotDraws.seq})` }).from(t.kotDraws).where(eq(t.kotDraws.effectId, effect.id)))[0]
  return {
    effectId: effect.id,
    fresh: true,
    firstTime: Number(first?.seq) === ins[0].seq,
    ...(extra.message ? { message: { id: extra.message.id, text: extra.message.text } } : {}),
  }
}

export function createApp(opts: { rng?: () => number; push?: NotifyDeps } = {}) {
  const rng = opts.rng ?? Math.random
  const notifyDeps: NotifyDeps = opts.push ?? {}

  /** 通知はレスポンスの後で実行（waitUntil）。実行環境が無い（テスト等）ときはその場で待つ。失敗しても登録は成功のまま */
  async function defer(c: AppContext, job: () => Promise<unknown>): Promise<void> {
    const p = job().catch(() => undefined)
    try {
      c.executionCtx.waitUntil(p)
    } catch {
      await p
    }
  }
  const tripLite = (trip: { id: string; timezone: string | null }): TripLite => ({ id: trip.id, timezone: trip.timezone })
  const deviceHeader = (c: AppContext): string | undefined => {
    const v = c.req.header('x-device-id')
    return v && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined
  }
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

  app.post('/api/logout', async (c) => {
    // ログアウトした端末に通知が届き続けないよう、有効なセッションのときだけ、その端末の購読を削除する
    // （未認証の呼び出しで他人の購読を消せないようにする）
    const devId = deviceHeader(c)
    const valid = c.env.SESSION_SECRET && (await verifySession(c.env.SESSION_SECRET, getCookie(c, cookieName(c))))
    if (valid && devId) {
      try {
        await drizzle(c.env.DB).delete(t.pushSubscriptions).where(eq(t.pushSubscriptions.deviceId, devId))
      } catch (e) {
        console.error('logout cleanup failed:', e instanceof Error ? e.name : 'unknown')
      }
    }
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
    const [ex, xc, rates, walletRows, areaRows, categoryRows, tagRows, tagMap] = await Promise.all([
      db.select().from(t.expenses).where(eq(t.expenses.tripId, trip.id)).orderBy(asc(t.expenses.date), asc(t.expenses.createdAt)),
      db.select().from(t.exchanges).where(eq(t.exchanges.tripId, trip.id)).orderBy(asc(t.exchanges.date), asc(t.exchanges.createdAt)),
      db.select().from(t.rateSettings).where(eq(t.rateSettings.tripId, trip.id)),
      db.select().from(t.wallets).where(eq(t.wallets.tripId, trip.id)).orderBy(asc(t.wallets.sortOrder), asc(t.wallets.createdAt)),
      db.select().from(t.areas).where(eq(t.areas.tripId, trip.id)).orderBy(asc(t.areas.sortOrder), asc(t.areas.createdAt), asc(t.areas.id)),
      db.select().from(t.categories).where(eq(t.categories.tripId, trip.id)).orderBy(asc(t.categories.sortOrder), asc(t.categories.createdAt), asc(t.categories.id)),
      db.select().from(t.tags).where(eq(t.tags.tripId, trip.id)).orderBy(asc(t.tags.sortOrder), asc(t.tags.createdAt), asc(t.tags.id)),
      tagIdMap(db, trip.id),
    ])
    const state: AppState = {
      trip: { id: trip.id, name: trip.name, startDate: trip.startDate, endDate: trip.endDate, timezone: trip.timezone },
      members: members.map((m) => ({ id: m.id, name: m.name, sortOrder: m.sortOrder })),
      wallets: walletRows.map((w) => ({ id: w.id, name: w.name, sortOrder: w.sortOrder })),
      expenses: ex.map((r) => rowToExpense(r, tagMap.get(r.id))),
      exchanges: xc.map(rowToExchange),
      rates: rates.map((r) => ({ currency: r.currency, rateMicro: r.rateMicro })),
      areas: areaRows.map(rowToArea),
      categories: categoryRows.map(rowToCategory),
      tags: tagRows.map(rowToTag),
    }
    return c.json(state)
  })

  /** この端末（x-device-id）の所有者。未登録は null */
  const deviceOwner = async (c: AppContext, db: DrizzleD1Database, tripId: string): Promise<string | null> => actorOf(db, tripId, deviceHeader(c))

  /**
   * ふたりで共有するコット図鑑。発見した演出・回数・最初の遭遇（日時と都市）を返す（支出の内容は含まない）。
   * firstSeen（NEW）は共有ではなくメンバー単位: ?memberId= か x-device-id の所有者の kot_seen で判定する（特定できなければ false）。
   */
  app.get('/api/kot', async (c) => {
    const { db, trip, members } = await loadTrip(c)
    const q = c.req.query('memberId')
    if (q !== undefined && !members.some((m) => m.id === q)) throw new ApiError(400, 'VALIDATION', 'メンバーが不正です')
    const memberId = q ?? (await deviceOwner(c, db, trip.id))
    const [draws, seenRows, areaRows] = await Promise.all([
      db.select().from(t.kotDraws).orderBy(asc(t.kotDraws.createdAt), asc(t.kotDraws.seq)),
      memberId ? db.select().from(t.kotSeen).where(eq(t.kotSeen.memberId, memberId)) : Promise.resolve([]),
      db.select().from(t.areas).where(eq(t.areas.tripId, trip.id)),
    ])
    const seen = new Set(seenRows.map((r) => r.effectId))
    const areaById = new Map(areaRows.map((a) => [a.id, a]))
    const flagOf = (a: (typeof areaRows)[number]): string | null => a.flag ?? (a.parentId ? (areaById.get(a.parentId)?.flag ?? null) : null)
    const byEffect = new Map<string, { first: (typeof draws)[number]; count: number; live: boolean }>()
    for (const d of draws) {
      if (!isKotId(d.effectId)) continue
      const cur = byEffect.get(d.effectId)
      if (!cur) byEffect.set(d.effectId, { first: d, count: 1, live: d.backfilled !== 1 })
      else {
        cur.count += 1
        if (d.backfilled !== 1) cur.live = true
      }
    }
    const found: KotFound[] = [...byEffect.entries()].map(([effectId, v]) => {
      const area = v.first.areaId ? areaById.get(v.first.areaId) : undefined
      return {
        effectId,
        count: v.count,
        firstAt: v.first.createdAt,
        firstAreaId: area?.id ?? null,
        firstAreaName: area?.name ?? null,
        firstAreaFlag: area ? flagOf(area) : null,
        firstSeen: memberId !== null && v.live && !seen.has(effectId),
      }
    })
    return c.json({ found } satisfies KotCollection)
  })

  /** NEW を確認済みにする（メンバー単位）。memberId 省略時は x-device-id の所有者 */
  app.post('/api/kot/seen', async (c) => {
    const input = await parse(c, kotSeenSchema)
    const { db, trip, members } = await loadTrip(c)
    const memberId = await resolveMember(c, input.memberId, members.map((m) => m.id), db, trip.id)
    const ids = [...new Set(input.effectIds.filter(isKotId))]
    const now = new Date().toISOString()
    for (const part of chunk(ids)) {
      await db.insert(t.kotSeen).values(part.map((effectId) => ({ memberId, effectId, seenAt: now }))).onConflictDoNothing()
    }
    return c.json({ ok: true, memberId, marked: ids.length })
  })

  /**
   * 既存の支出への割り当て（コットの抽選結果と、過去分のマイルストーン）。冪等で、何度呼んでも同じ結果。
   * 通知・push は作らない。割り当て済みなら即座に { assigned: 0 }。
   */
  app.post('/api/kot/backfill', async (c) => {
    const { db, trip, members } = await loadTrip(c)
    const { assigned } = await backfillKot(db, trip.id, rng)
    let milestones = 0
    const none = (await db.select({ n: sql<number>`count(*)` }).from(t.milestones).where(eq(t.milestones.tripId, trip.id)))[0]
    if (assigned > 0 || Number(none?.n ?? 0) === 0) {
      const r = await evaluateMilestones(db, { tripId: trip.id, memberIds: members.map((m) => m.id), actor: null, newExpenseId: null, kotNew: false, now: new Date() })
      milestones = r.recorded
    }
    return c.json({ assigned, milestones })
  })

  app.get('/api/milestones', async (c) => {
    const { db, trip } = await loadTrip(c)
    const rows = await db.select().from(t.milestones).where(eq(t.milestones.tripId, trip.id)).orderBy(asc(t.milestones.achievedAt), asc(t.milestones.key))
    const items: MilestoneItem[] = []
    for (const r of rows) {
      let meta: MilestoneMeta
      try {
        meta = JSON.parse(r.meta) as MilestoneMeta
      } catch {
        meta = {}
      }
      const text = milestoneText(r.key, meta)
      if (text) items.push({ key: r.key, text, achievedAt: r.achievedAt, memberId: r.memberId, expenseId: r.expenseId, meta })
    }
    return c.json({ milestones: items } satisfies MilestoneList)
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

  /**
   * 分類の検証。同一旅行内のIDだけを許可し、アーカイブ済みは「新しく選ぶ」ことを拒否する
   * （既に付いている値を残すのは可）。タグの重複は無視する。
   */
  async function checkClassification(
    db: DrizzleD1Database,
    tripId: string,
    want: { areaId?: string | null; categoryId?: string | null; tagIds?: string[] },
    current: { areaId: string | null; categoryId: string | null; tagIds: string[] },
  ): Promise<{ tagIds: string[] | undefined }> {
    if (want.areaId) {
      const a = (await db.select().from(t.areas).where(and(eq(t.areas.id, want.areaId), eq(t.areas.tripId, tripId))))[0]
      if (!a) throw new ApiError(400, 'VALIDATION', 'エリアが見つかりません')
      if (a.kind === 'country') throw new ApiError(400, 'VALIDATION', 'エリアは都市または共通・移動を選んでください')
      if (a.archivedAt && a.id !== current.areaId) throw new ApiError(400, 'VALIDATION', 'このエリアはアーカイブされています')
    }
    if (want.categoryId) {
      const k = (await db.select().from(t.categories).where(and(eq(t.categories.id, want.categoryId), eq(t.categories.tripId, tripId))))[0]
      if (!k) throw new ApiError(400, 'VALIDATION', 'カテゴリが見つかりません')
      if (k.archivedAt && k.id !== current.categoryId) throw new ApiError(400, 'VALIDATION', 'このカテゴリはアーカイブされています')
    }
    if (want.tagIds === undefined) return { tagIds: undefined }
    const ids = [...new Set(want.tagIds)]
    if (ids.length > 0) {
      const rows = await db.select().from(t.tags).where(and(eq(t.tags.tripId, tripId), inArray(t.tags.id, ids)))
      if (rows.length !== ids.length) throw new ApiError(400, 'VALIDATION', 'タグが見つかりません')
      if (rows.some((r) => r.archivedAt && !current.tagIds.includes(r.id))) {
        throw new ApiError(400, 'VALIDATION', 'アーカイブされたタグは選べません')
      }
    }
    return { tagIds: ids }
  }

  /** 支出のタグを置き換え、付けたタグの last_used_at を更新する */
  async function replaceTags(db: DrizzleD1Database, expenseId: string, tagIds: string[], now: string, replace: boolean) {
    const stmts = []
    if (replace) stmts.push(db.delete(t.expenseTags).where(eq(t.expenseTags.expenseId, expenseId)))
    if (tagIds.length > 0) {
      stmts.push(db.insert(t.expenseTags).values(tagIds.map((tagId) => ({ expenseId, tagId }))).onConflictDoNothing())
      stmts.push(db.update(t.tags).set({ lastUsedAt: now }).where(inArray(t.tags.id, tagIds)))
    }
    if (stmts.length > 0) await db.batch(stmts as [(typeof stmts)[0], ...(typeof stmts)[number][]])
  }

  app.post('/api/expenses', async (c) => {
    const input = await parse(c, expenseInputSchema)
    // 新規登録ではカテゴリ必須（既存の未分類支出の編集は PUT で null のまま保存できる）
    if (!input.categoryId) throw new ApiError(400, 'VALIDATION', 'カテゴリを選択してください')
    const { db, trip, members } = await loadTrip(c)
    const v = await normalizeExpense(c, trip.id, input, members.map((m) => m.id))
    const now = new Date().toISOString()
    const createdBy = await actorOf(db, trip.id, deviceHeader(c))
    // 再送（同じIDが登録済み）のときは、その後にアーカイブされた分類でも失敗させない
    const already = (await db.select({ id: t.expenses.id }).from(t.expenses).where(and(eq(t.expenses.id, v.id), eq(t.expenses.tripId, trip.id))))[0]
    const cls = already
      ? { tagIds: undefined }
      : await checkClassification(db, trip.id, input, { areaId: null, categoryId: null, tagIds: [] })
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
        areaId: input.areaId ?? null,
        categoryId: input.categoryId,
        createdByMemberId: createdBy,
        version: 1,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: t.expenses.id })
    if (inserted.length > 0 && cls.tagIds && cls.tagIds.length > 0) await replaceTags(db, v.id, cls.tagIds, now, false)
    const row = (await db.select().from(t.expenses).where(and(eq(t.expenses.id, v.id), eq(t.expenses.tripId, trip.id))))[0]
    if (!row) throw new ApiError(409, 'ID_CONFLICT', 'IDが重複しています')
    // 演出（コット）は付加機能。失敗しても支出の保存結果はそのまま 201 で返し、再送や失敗表示を起こさない
    const created = inserted.length > 0
    let message: Reaction | null = null
    if (created) {
      // ひとこと（抽選結果としてサーバーで一度だけ確定し、kot_draws に保存。登録者にも受信者にも同じものを使う）
      try {
        message = await chooseReaction(db, notifyDeps, tripLite(trip), rowToExpense(row), await loadSnapshot(db, trip.id))
      } catch (e) {
        console.error('reaction pick failed:', e instanceof Error ? e.name : 'unknown')
      }
    }
    let kot: KotDrawOut | undefined
    try {
      kot = await drawKot(db, v.id, created, v.method, input.localHour, rng, { message, areaId: row.areaId, localDate: localParts((notifyDeps.now ?? (() => new Date()))(), trip.timezone ?? null).date })
    } catch (e) {
      console.error('kot draw failed:', e instanceof Error ? e.message : 'unknown')
    }
    // マイルストーン（付加機能。失敗しても登録は成功のまま）。通知履歴にだけ残し、push は送らない
    let achieved: { key: string; text: string }[] = []
    if (created) {
      try {
        achieved = (
          await evaluateMilestones(db, {
            tripId: trip.id,
            memberIds: members.map((m) => m.id),
            actor: createdBy,
            newExpenseId: v.id,
            kotNew: !!kot && kot.fresh && kot.firstTime,
            now: (notifyDeps.now ?? (() => new Date()))(),
          })
        ).live
      } catch (e) {
        console.error('milestone failed:', e instanceof Error ? e.name : 'unknown')
      }
    }
    const tagIds = (await tagIdMap(db, trip.id)).get(row.id)
    const created201 = rowToExpense(row, tagIds)
    if (created) {
      const devId = deviceHeader(c)
      const messageId = kot?.message?.id ?? null
      await defer(c, async () =>
        notifyExpenseEvent(db, c.env, notifyDeps, { kind: 'expense_added', trip: tripLite(trip), expense: created201, actor: await actorOf(db, trip.id, devId), messageId }),
      )
    }
    return c.json({ ...created201, ...(kot ? { kot } : {}), ...(achieved.length > 0 ? { milestones: achieved } : {}) }, 201)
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
    const tagMapNow = await tagIdMap(db, trip.id)
    const cls = await checkClassification(db, trip.id, input, {
      areaId: cur.areaId,
      categoryId: cur.categoryId,
      tagIds: tagMapNow.get(id) ?? [],
    })
    const keyChanged =
      cur.amount !== v.amount || cur.currency !== v.currency || cur.payerId !== v.payerId || cur.method !== v.method
    if (keyChanged && cur.confirmedJpy !== null && v.confirmedJpy === cur.confirmedJpy) {
      throw new ApiError(422, 'RECONFIRM_REQUIRED', '金額・通貨・支払者・支払い方法を変更したため、確定日本円金額を再入力するか空欄にしてください')
    }
    const now = new Date().toISOString()
    const remainBefore = await remainingBefore(db, trip.id)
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
        // 分類は省略なら変更しない。null は未分類にする
        areaId: input.areaId === undefined ? cur.areaId : input.areaId,
        categoryId: input.categoryId === undefined ? cur.categoryId : input.categoryId,
        version: cur.version + 1,
        updatedAt: now,
      })
      .where(and(eq(t.expenses.id, id), eq(t.expenses.version, cur.version)))
      .returning()
    if (r.length === 0) throw new ApiError(409, 'CONFLICT', '他の端末で更新されています。最新の内容を読み込んでください')
    if (cls.tagIds !== undefined) await replaceTags(db, id, cls.tagIds, now, true)
    const updated = rowToExpense(r[0], cls.tagIds ?? tagMapNow.get(id))
    const devId = deviceHeader(c)
    const memberIds = members.map((m) => m.id)
    const changed = isNotifiableChange(rowToExpense(cur), updated, memberIds)
    await defer(c, async () => {
      const actor = await actorOf(db, trip.id, devId)
      if (changed) await notifyExpenseEvent(db, c.env, notifyDeps, { kind: 'expense_updated', trip: tripLite(trip), expense: updated, actor })
      await notifySettlementIfCompleted(db, c.env, notifyDeps, {
        trip: tripLite(trip), actor, before: remainBefore, source: 'expense', entityId: id, version: updated.version, expenseId: id,
      })
    })
    return c.json(updated)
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
    const remainBefore = await remainingBefore(db, trip.id)
    const r = await db
      .update(t.expenses)
      .set({ confirmedJpy: input.confirmedJpy, version: cur.version + 1, updatedAt: new Date().toISOString() })
      .where(and(eq(t.expenses.id, id), eq(t.expenses.version, cur.version)))
      .returning()
    if (r.length === 0) throw new ApiError(409, 'CONFLICT', '他の端末で更新されています。最新の内容を読み込んでください')
    const devId = deviceHeader(c)
    await defer(c, async () =>
      notifySettlementIfCompleted(db, c.env, notifyDeps, {
        trip: tripLite(trip), actor: await actorOf(db, trip.id, devId), before: remainBefore, source: 'confirm', entityId: id, version: r[0].version, expenseId: id,
      }),
    )
    return c.json(rowToExpense(r[0], (await tagIdMap(db, trip.id)).get(id)))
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
    const r = await db.delete(t.expenses).where(and(...cond)).returning()
    if (r.length === 0) {
      const exists = (await db.select({ id: t.expenses.id }).from(t.expenses).where(eq(t.expenses.id, id)))[0]
      // 既に削除済みなら成功扱い（再試行の冪等性）
      if (!exists) return c.json({ ok: true })
      throw new ApiError(409, 'CONFLICT', '他の端末で更新されています。最新の内容を読み込んでください')
    }
    await db.delete(t.expenseTags).where(eq(t.expenseTags.expenseId, id))
    const gone = rowToExpense(r[0])
    const devId = deviceHeader(c)
    await defer(c, async () =>
      notifyExpenseEvent(db, c.env, notifyDeps, { kind: 'expense_deleted', trip: tripLite(trip), expense: gone, actor: await actorOf(db, trip.id, devId) }),
    )
    return c.json({ ok: true })
  })

  // ---- 両替 ----

  app.post('/api/exchanges', async (c) => {
    const input = await parse(c, exchangeInputSchema)
    const { db, trip, members } = await loadTrip(c)
    if (!members.some((m) => m.id === input.ownerId)) throw new ApiError(400, 'VALIDATION', '所有者が不正です')
    if (input.sourceWalletId) await assertWalletInTrip(c, trip.id, input.sourceWalletId)
    const now = new Date().toISOString()
    const remainBefore = await remainingBefore(db, trip.id)
    const insertedX = await db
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
      .returning({ id: t.exchanges.id })
    const row = (await db.select().from(t.exchanges).where(and(eq(t.exchanges.id, input.id), eq(t.exchanges.tripId, trip.id))))[0]
    if (!row) throw new ApiError(409, 'ID_CONFLICT', 'IDが重複しています')
    if (insertedX.length > 0) {
      const devId = deviceHeader(c)
      await defer(c, async () =>
        notifySettlementIfCompleted(db, c.env, notifyDeps, {
          trip: tripLite(trip), actor: await actorOf(db, trip.id, devId), before: remainBefore, source: 'exchange', entityId: row.id, version: row.version,
        }),
      )
    }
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
    const remainBefore = await remainingBefore(db, trip.id)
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
    const devId = deviceHeader(c)
    await defer(c, async () =>
      notifySettlementIfCompleted(db, c.env, notifyDeps, {
        trip: tripLite(trip), actor: await actorOf(db, trip.id, devId), before: remainBefore, source: 'exchange', entityId: id, version: r[0].version,
      }),
    )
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
    const remainBefore = await remainingBefore(db, trip.id)
    const r = await db.delete(t.exchanges).where(and(...cond)).returning()
    if (r.length === 0) {
      const exists = (await db.select({ id: t.exchanges.id }).from(t.exchanges).where(eq(t.exchanges.id, id)))[0]
      if (!exists) return c.json({ ok: true })
      throw new ApiError(409, 'CONFLICT', '他の端末で更新されています。最新の内容を読み込んでください')
    }
    const devId = deviceHeader(c)
    await defer(c, async () =>
      notifySettlementIfCompleted(db, c.env, notifyDeps, {
        trip: tripLite(trip), actor: await actorOf(db, trip.id, devId), before: remainBefore, source: 'exchange-delete', entityId: id, version: r[0].version,
      }),
    )
    return c.json({ ok: true })
  })

  // ---- 分類（エリア・カテゴリ・タグ）----
  // すべて旅行単位・ID管理。物理削除せずアーカイブする。作成はクライアント生成IDで冪等。

  const maxSort = (rows: { sortOrder: number }[]) => rows.reduce((m, r) => Math.max(m, r.sortOrder), -1)
  const duplicate = () => new ApiError(409, 'DUPLICATE_NAME', '同じ名前がすでにあります')

  /** 並び替え: 指定したIDを渡した順に 0.. の sort_order にする（グループ内の全ID＝アーカイブ済み含む を渡す） */
  async function applyOrder(db: DrizzleD1Database, table: typeof t.areas | typeof t.categories | typeof t.tags, ids: string[]) {
    const stmts = ids.map((id, i) => db.update(table).set({ sortOrder: i }).where(eq(table.id, id)))
    if (stmts.length > 0) await db.batch(stmts as [(typeof stmts)[0], ...(typeof stmts)[number][]])
  }

  function assertUnique(ids: string[]) {
    if (new Set(ids).size !== ids.length) throw new ApiError(400, 'VALIDATION', 'IDが重複しています')
  }

  // エリア
  app.post('/api/areas', async (c) => {
    const input = await parse(c, areaInputSchema)
    const { db, trip } = await loadTrip(c)
    const rows = await db.select().from(t.areas).where(eq(t.areas.tripId, trip.id))
    const same = rows.find((r) => r.id === input.id)
    if (same) return c.json(rowToArea(same), 201) // 再送
    const now = new Date().toISOString()
    let values: typeof t.areas.$inferInsert
    if (input.kind === 'common') {
      const common = rows.find((r) => r.kind === 'common')
      if (common) return c.json(rowToArea(common), 201) // 旅行に1つ。すでにあればそれを返す
      values = {
        id: input.id, tripId: trip.id, kind: 'common', parentId: null, name: COMMON_AREA_NAME, flag: COMMON_AREA_FLAG,
        note: null, sortOrder: maxSort(rows.filter((r) => r.parentId === null)) + 1, archivedAt: null, createdAt: now,
      }
    } else if (input.kind === 'country') {
      if (rows.some((r) => r.kind === 'country' && nameKey(r.name) === nameKey(input.name))) throw duplicate()
      values = {
        id: input.id, tripId: trip.id, kind: 'country', parentId: null, name: input.name, flag: input.flag,
        note: input.note || null, sortOrder: maxSort(rows.filter((r) => r.parentId === null)) + 1, archivedAt: null, createdAt: now,
      }
    } else {
      const parent = rows.find((r) => r.id === input.parentId && r.kind === 'country')
      if (!parent) throw new ApiError(400, 'VALIDATION', '国が見つかりません')
      if (parent.archivedAt) throw new ApiError(400, 'VALIDATION', 'この国はアーカイブされています')
      const sibs = rows.filter((r) => r.parentId === parent.id)
      if (sibs.some((r) => nameKey(r.name) === nameKey(input.name))) throw duplicate()
      values = {
        id: input.id, tripId: trip.id, kind: 'city', parentId: parent.id, name: input.name, flag: null,
        note: input.note || null, sortOrder: maxSort(sibs) + 1, archivedAt: null, createdAt: now,
      }
    }
    await db.insert(t.areas).values(values).onConflictDoNothing()
    const row = (await db.select().from(t.areas).where(and(eq(t.areas.id, input.id), eq(t.areas.tripId, trip.id))))[0]
    if (!row) throw new ApiError(409, 'ID_CONFLICT', 'IDが重複しています')
    return c.json(rowToArea(row), 201)
  })

  app.put('/api/areas/reorder', async (c) => {
    const { ids } = await parse(c, reorderSchema)
    assertUnique(ids)
    const { db, trip } = await loadTrip(c)
    const rows = await db.select().from(t.areas).where(eq(t.areas.tripId, trip.id))
    const picked = ids.map((id) => rows.find((r) => r.id === id))
    if (picked.some((r) => !r)) throw new ApiError(400, 'VALIDATION', 'エリアが見つかりません')
    // 並び替えは同じ階層（国と共通・移動、または同じ国の都市）のなかだけ
    if (new Set(picked.map((r) => r!.parentId)).size > 1) throw new ApiError(400, 'VALIDATION', '同じ階層のエリアだけ並び替えできます')
    await applyOrder(db, t.areas, ids)
    return c.json({ ok: true })
  })

  app.put('/api/areas/:id', async (c) => {
    const input = await parse(c, areaUpdateSchema)
    const { db, trip } = await loadTrip(c)
    const id = c.req.param('id')
    const rows = await db.select().from(t.areas).where(eq(t.areas.tripId, trip.id))
    const cur = rows.find((r) => r.id === id)
    if (!cur) throw new ApiError(404, 'NOT_FOUND', 'エリアが見つかりません')
    if (input.name !== undefined && cur.kind !== 'common') {
      const key = nameKey(input.name)
      if (rows.some((r) => r.id !== id && r.kind === cur.kind && r.parentId === cur.parentId && nameKey(r.name) === key)) {
        throw duplicate()
      }
    }
    const r = await db
      .update(t.areas)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.flag !== undefined ? { flag: input.flag || null } : {}),
        ...(input.note !== undefined ? { note: input.note || null } : {}),
      })
      .where(and(eq(t.areas.id, id), eq(t.areas.tripId, trip.id)))
      .returning()
    return c.json(rowToArea(r[0]))
  })

  /**
   * アーカイブ／解除。国をアーカイブするとその都市もアーカイブされる。
   * アーカイブ済みの国の都市を解除すると、国も一緒に解除される（都市だけ有効で国が無効という状態を作らない）。
   */
  app.put('/api/areas/:id/archive', async (c) => {
    const { archived } = await parse(c, archiveSchema)
    const { db, trip } = await loadTrip(c)
    const id = c.req.param('id')
    const rows = await db.select().from(t.areas).where(eq(t.areas.tripId, trip.id))
    const cur = rows.find((r) => r.id === id)
    if (!cur) throw new ApiError(404, 'NOT_FOUND', 'エリアが見つかりません')
    const now = new Date().toISOString()
    const stmts = [db.update(t.areas).set({ archivedAt: archived ? (cur.archivedAt ?? now) : null }).where(eq(t.areas.id, id))]
    if (archived && cur.kind === 'country') {
      stmts.push(db.update(t.areas).set({ archivedAt: now }).where(and(eq(t.areas.parentId, id), sql`${t.areas.archivedAt} IS NULL`)))
    }
    if (!archived && cur.kind === 'city' && cur.parentId) {
      stmts.push(db.update(t.areas).set({ archivedAt: null }).where(eq(t.areas.id, cur.parentId)))
    }
    await db.batch(stmts as [(typeof stmts)[0], ...(typeof stmts)[number][]])
    const row = (await db.select().from(t.areas).where(eq(t.areas.id, id)))[0]
    return c.json(rowToArea(row))
  })

  // カテゴリ
  app.post('/api/categories', async (c) => {
    const input = await parse(c, categoryInputSchema)
    const { db, trip } = await loadTrip(c)
    const rows = await db.select().from(t.categories).where(eq(t.categories.tripId, trip.id))
    const same = rows.find((r) => r.id === input.id)
    if (same) return c.json(rowToCategory(same), 201) // 再送
    if (rows.some((r) => nameKey(r.name) === nameKey(input.name))) throw duplicate()
    await db
      .insert(t.categories)
      .values({
        id: input.id,
        tripId: trip.id,
        name: input.name,
        emoji: input.emoji || null,
        color: (input.color ?? pickCategoryColor(rows.map((r) => r.color))).toLowerCase(),
        sortOrder: maxSort(rows) + 1,
        createdAt: new Date().toISOString(),
      })
      .onConflictDoNothing()
    const row = (await db.select().from(t.categories).where(and(eq(t.categories.id, input.id), eq(t.categories.tripId, trip.id))))[0]
    if (!row) throw new ApiError(409, 'ID_CONFLICT', 'IDが重複しています')
    return c.json(rowToCategory(row), 201)
  })

  app.put('/api/categories/reorder', async (c) => {
    const { ids } = await parse(c, reorderSchema)
    assertUnique(ids)
    const { db, trip } = await loadTrip(c)
    const rows = await db.select({ id: t.categories.id }).from(t.categories).where(and(eq(t.categories.tripId, trip.id), inArray(t.categories.id, ids)))
    if (rows.length !== ids.length) throw new ApiError(400, 'VALIDATION', 'カテゴリが見つかりません')
    await applyOrder(db, t.categories, ids)
    return c.json({ ok: true })
  })

  app.put('/api/categories/:id', async (c) => {
    const input = await parse(c, categoryUpdateSchema)
    const { db, trip } = await loadTrip(c)
    const id = c.req.param('id')
    const rows = await db.select().from(t.categories).where(eq(t.categories.tripId, trip.id))
    if (!rows.some((r) => r.id === id)) throw new ApiError(404, 'NOT_FOUND', 'カテゴリが見つかりません')
    if (input.name !== undefined) {
      const key = nameKey(input.name)
      if (rows.some((r) => r.id !== id && nameKey(r.name) === key)) throw duplicate()
    }
    const r = await db
      .update(t.categories)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.emoji !== undefined ? { emoji: input.emoji || null } : {}),
        ...(input.color !== undefined ? { color: input.color.toLowerCase() } : {}),
      })
      .where(and(eq(t.categories.id, id), eq(t.categories.tripId, trip.id)))
      .returning()
    return c.json(rowToCategory(r[0]))
  })

  app.put('/api/categories/:id/archive', async (c) => {
    const { archived } = await parse(c, archiveSchema)
    const { db, trip } = await loadTrip(c)
    const id = c.req.param('id')
    const cur = (await db.select().from(t.categories).where(and(eq(t.categories.id, id), eq(t.categories.tripId, trip.id))))[0]
    if (!cur) throw new ApiError(404, 'NOT_FOUND', 'カテゴリが見つかりません')
    const r = await db
      .update(t.categories)
      .set({ archivedAt: archived ? (cur.archivedAt ?? new Date().toISOString()) : null })
      .where(eq(t.categories.id, id))
      .returning()
    return c.json(rowToCategory(r[0]))
  })

  // タグ
  app.post('/api/tags', async (c) => {
    const input = await parse(c, tagInputSchema)
    const { db, trip } = await loadTrip(c)
    const rows = await db.select().from(t.tags).where(eq(t.tags.tripId, trip.id))
    const same = rows.find((r) => r.id === input.id)
    if (same) return c.json(rowToTag(same), 201) // 再送
    if (rows.some((r) => nameKey(r.name) === nameKey(input.name))) throw duplicate()
    await db
      .insert(t.tags)
      .values({
        id: input.id,
        tripId: trip.id,
        name: input.name,
        emoji: input.emoji || null,
        sortOrder: maxSort(rows) + 1,
        createdAt: new Date().toISOString(),
      })
      .onConflictDoNothing()
    const row = (await db.select().from(t.tags).where(and(eq(t.tags.id, input.id), eq(t.tags.tripId, trip.id))))[0]
    if (!row) throw new ApiError(409, 'ID_CONFLICT', 'IDが重複しています')
    return c.json(rowToTag(row), 201)
  })

  app.put('/api/tags/reorder', async (c) => {
    const { ids } = await parse(c, reorderSchema)
    assertUnique(ids)
    const { db, trip } = await loadTrip(c)
    const rows = await db.select({ id: t.tags.id }).from(t.tags).where(and(eq(t.tags.tripId, trip.id), inArray(t.tags.id, ids)))
    if (rows.length !== ids.length) throw new ApiError(400, 'VALIDATION', 'タグが見つかりません')
    await applyOrder(db, t.tags, ids)
    return c.json({ ok: true })
  })

  app.put('/api/tags/:id', async (c) => {
    const input = await parse(c, tagUpdateSchema)
    const { db, trip } = await loadTrip(c)
    const id = c.req.param('id')
    const rows = await db.select().from(t.tags).where(eq(t.tags.tripId, trip.id))
    if (!rows.some((r) => r.id === id)) throw new ApiError(404, 'NOT_FOUND', 'タグが見つかりません')
    if (input.name !== undefined) {
      const key = nameKey(input.name)
      if (rows.some((r) => r.id !== id && nameKey(r.name) === key)) throw duplicate()
    }
    const r = await db
      .update(t.tags)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.emoji !== undefined ? { emoji: input.emoji || null } : {}),
      })
      .where(and(eq(t.tags.id, id), eq(t.tags.tripId, trip.id)))
      .returning()
    return c.json(rowToTag(r[0]))
  })

  app.put('/api/tags/:id/archive', async (c) => {
    const { archived } = await parse(c, archiveSchema)
    const { db, trip } = await loadTrip(c)
    const id = c.req.param('id')
    const cur = (await db.select().from(t.tags).where(and(eq(t.tags.id, id), eq(t.tags.tripId, trip.id))))[0]
    if (!cur) throw new ApiError(404, 'NOT_FOUND', 'タグが見つかりません')
    const r = await db
      .update(t.tags)
      .set({ archivedAt: archived ? (cur.archivedAt ?? new Date().toISOString()) : null })
      .where(eq(t.tags.id, id))
      .returning()
    return c.json(rowToTag(r[0]))
  })

  /**
   * 一括分類（原子的: D1 batch）。対象外の項目は変えない。
   * 変えるのは area_id / category_id / expense_tags と version / updated_at だけ（精算に関わる列は触らない）。
   */
  app.post('/api/expenses/classify', async (c) => {
    const input = await parse(c, classifyInputSchema)
    const { db, trip } = await loadTrip(c)
    const ids = [...new Set(input.ids)]
    const add = [...new Set(input.addTagIds ?? [])]
    const remove = [...new Set(input.removeTagIds ?? [])]
    if (add.some((x) => remove.includes(x))) throw new ApiError(400, 'VALIDATION', '追加と解除に同じタグは指定できません')

    const found = new Set<string>()
    for (const part of chunk(ids)) {
      const rows = await db.select({ id: t.expenses.id }).from(t.expenses).where(and(eq(t.expenses.tripId, trip.id), inArray(t.expenses.id, part)))
      for (const r of rows) found.add(r.id)
    }
    if (found.size !== ids.length) throw new ApiError(404, 'NOT_FOUND', '支出が見つかりません（削除された可能性があります）')

    // 設定するエリア/カテゴリ・追加するタグはアーカイブ済みを拒否。解除するタグは旅行内にあればよい
    await checkClassification(db, trip.id, { areaId: input.areaId, categoryId: input.categoryId, tagIds: add }, { areaId: null, categoryId: null, tagIds: [] })
    if (remove.length > 0) {
      const rows = await db.select({ id: t.tags.id }).from(t.tags).where(and(eq(t.tags.tripId, trip.id), inArray(t.tags.id, remove)))
      if (rows.length !== remove.length) throw new ApiError(400, 'VALIDATION', 'タグが見つかりません')
    }

    const now = new Date().toISOString()
    const D = c.env.DB
    const stmts: D1PreparedStatement[] = []
    for (const part of chunk(ids)) {
      const ph = part.map(() => '?').join(',')
      const sets = ['version = version + 1', 'updated_at = ?']
      const binds: (string | null)[] = [now]
      if (input.areaId !== undefined) {
        sets.push('area_id = ?')
        binds.push(input.areaId)
      }
      if (input.categoryId !== undefined) {
        sets.push('category_id = ?')
        binds.push(input.categoryId)
      }
      stmts.push(D.prepare(`UPDATE expenses SET ${sets.join(', ')} WHERE trip_id = ? AND id IN (${ph})`).bind(...binds, trip.id, ...part))
      for (const tagId of add) {
        stmts.push(D.prepare(`INSERT OR IGNORE INTO expense_tags (expense_id, tag_id) SELECT id, ? FROM expenses WHERE trip_id = ? AND id IN (${ph})`).bind(tagId, trip.id, ...part))
      }
      for (const tagId of remove) {
        stmts.push(D.prepare(`DELETE FROM expense_tags WHERE tag_id = ? AND expense_id IN (${ph})`).bind(tagId, ...part))
      }
    }
    if (add.length > 0) {
      stmts.push(D.prepare(`UPDATE tags SET last_used_at = ? WHERE trip_id = ? AND id IN (${add.map(() => '?').join(',')})`).bind(now, trip.id, ...add))
    }
    await D.batch(stmts)

    const tagMap = await tagIdMap(db, trip.id)
    const out: Expense[] = []
    for (const part of chunk(ids)) {
      const rows = await db.select().from(t.expenses).where(and(eq(t.expenses.tripId, trip.id), inArray(t.expenses.id, part)))
      for (const r of rows) out.push(rowToExpense(r, tagMap.get(r.id)))
    }
    return c.json({ expenses: out })
  })

  // ---- Web Push・通知履歴 ----

  const deviceView = async (db: DrizzleD1Database, d: typeof t.pushDevices.$inferSelect): Promise<PushDevice> => {
    const n = await db.select({ n: sql<number>`count(*)` }).from(t.pushSubscriptions).where(eq(t.pushSubscriptions.deviceId, d.id))
    return { deviceId: d.id, ownerMemberId: d.ownerMemberId, prefs: parsePushPrefs(d.prefs), subscribed: Number(n[0]?.n ?? 0) > 0 }
  }

  app.get('/api/push/config', (c) => {
    const publicKey = c.env.VAPID_PUBLIC_KEY ?? ''
    return c.json({ publicKey, configured: vapidFrom(c.env) !== null } satisfies PushConfig)
  })

  app.put('/api/push/device', async (c) => {
    const input = await parse(c, deviceInputSchema)
    const { db, trip, members } = await loadTrip(c)
    if (!members.some((m) => m.id === input.ownerMemberId)) throw new ApiError(400, 'VALIDATION', '所有者が不正です')
    const cur = (await db.select().from(t.pushDevices).where(eq(t.pushDevices.id, input.deviceId)))[0]
    if (cur && cur.tripId !== trip.id) throw new ApiError(409, 'ID_CONFLICT', 'IDが重複しています')
    const now = new Date().toISOString()
    const prefs = JSON.stringify({ ...parsePushPrefs(cur?.prefs), ...(input.prefs ?? {}) })
    const rows = await db
      .insert(t.pushDevices)
      .values({ id: input.deviceId, tripId: trip.id, ownerMemberId: input.ownerMemberId, prefs, createdAt: now, lastSeenAt: now })
      .onConflictDoUpdate({ target: t.pushDevices.id, set: { ownerMemberId: input.ownerMemberId, prefs, lastSeenAt: now } })
      .returning()
    return c.json(await deviceView(db, rows[0]))
  })

  app.get('/api/push/device/:id', async (c) => {
    const { db, trip } = await loadTrip(c)
    const d = (await db.select().from(t.pushDevices).where(and(eq(t.pushDevices.id, c.req.param('id')), eq(t.pushDevices.tripId, trip.id))))[0]
    if (!d) throw new ApiError(404, 'NOT_FOUND', '端末が登録されていません')
    return c.json(await deviceView(db, d))
  })

  app.post('/api/push/subscribe', async (c) => {
    const input = await parse(c, subscribeInputSchema)
    const { endpoint, keys } = input.subscription
    if (!isAllowedPushEndpoint(endpoint)) throw new ApiError(400, 'VALIDATION', '通知の宛先が不正です')
    try {
      const pub = b64urlDecode(keys.p256dh)
      if (pub.length !== 65 || pub[0] !== 4 || b64urlDecode(keys.auth).length !== 16) throw new Error('len')
    } catch {
      throw new ApiError(400, 'VALIDATION', '購読の鍵が不正です')
    }
    const { db, trip } = await loadTrip(c)
    const d = (await db.select().from(t.pushDevices).where(and(eq(t.pushDevices.id, input.deviceId), eq(t.pushDevices.tripId, trip.id))))[0]
    if (!d) throw new ApiError(404, 'NOT_FOUND', '端末が登録されていません')
    const now = new Date().toISOString()
    // 端末ごとに購読は 1 つ（ブラウザの再購読で endpoint が変わっても古いものを残さない）
    await db.batch([
      db.delete(t.pushSubscriptions).where(and(eq(t.pushSubscriptions.deviceId, d.id), sql`${t.pushSubscriptions.endpoint} <> ${endpoint}`)),
      db
        .insert(t.pushSubscriptions)
        .values({ endpoint, deviceId: d.id, p256dh: keys.p256dh, auth: keys.auth, createdAt: now })
        .onConflictDoUpdate({ target: t.pushSubscriptions.endpoint, set: { deviceId: d.id, p256dh: keys.p256dh, auth: keys.auth, failureCount: 0 } }),
      db.update(t.pushDevices).set({ lastSeenAt: now }).where(eq(t.pushDevices.id, d.id)),
    ])
    return c.json({ ok: true, subscribed: true })
  })

  app.delete('/api/push/subscribe', async (c) => {
    const { endpoint } = await parse(c, unsubscribeInputSchema)
    await drizzle(c.env.DB).delete(t.pushSubscriptions).where(eq(t.pushSubscriptions.endpoint, endpoint))
    return c.json({ ok: true })
  })

  app.post('/api/push/test', async (c) => {
    const { deviceId } = await parse(c, pushTestInputSchema)
    const { db, trip } = await loadTrip(c)
    const d = (await db.select().from(t.pushDevices).where(and(eq(t.pushDevices.id, deviceId), eq(t.pushDevices.tripId, trip.id))))[0]
    if (!d) throw new ApiError(404, 'NOT_FOUND', '端末が登録されていません')
    if (!vapidFrom(c.env)) throw new ApiError(409, 'NOT_CONFIGURED', 'サーバーの通知設定が未完了です')
    const results = await sendTestPush(db, c.env, notifyDeps, tripLite(trip), d)
    if (results.length === 0) throw new ApiError(409, 'NO_SUBSCRIPTION', 'この端末は通知が有効になっていません')
    return c.json({ ok: results.some((r) => r === 'ok'), results })
  })

  /** 通知の対象メンバー: 明示された memberId が優先、なければ x-device-id の端末の所有者 */
  async function resolveMember(c: AppContext, explicit: string | undefined, memberIds: string[], db: DrizzleD1Database, tripId: string): Promise<string> {
    if (explicit !== undefined) {
      if (!memberIds.includes(explicit)) throw new ApiError(400, 'VALIDATION', 'メンバーが不正です')
      return explicit
    }
    const owner = await actorOf(db, tripId, deviceHeader(c))
    if (!owner) throw new ApiError(400, 'NO_MEMBER', '端末が未登録です。memberId を指定してください')
    return owner
  }

  const unreadOf = async (db: DrizzleD1Database, memberId: string) =>
    Number(
      (await db.select({ n: sql<number>`count(*)` }).from(t.notifications).where(and(eq(t.notifications.recipientMemberId, memberId), isNull(t.notifications.readAt))))[0]?.n ?? 0,
    )

  app.get('/api/notifications', async (c) => {
    const { db, trip, members } = await loadTrip(c)
    const memberId = await resolveMember(c, c.req.query('memberId'), members.map((m) => m.id), db, trip.id)
    const limit = Math.min(100, Math.max(1, Number(c.req.query('limit') ?? 30) || 30))
    const conds = [eq(t.notifications.recipientMemberId, memberId)]
    const cursor = c.req.query('cursor')
    if (cursor) {
      const i = cursor.indexOf('|')
      if (i <= 0) throw new ApiError(400, 'VALIDATION', 'cursor が不正です')
      const at = cursor.slice(0, i)
      const cid = cursor.slice(i + 1)
      conds.push(or(lt(t.notifications.createdAt, at), and(eq(t.notifications.createdAt, at), lt(t.notifications.id, cid)))!)
    }
    const rows = await db
      .select({ n: t.notifications, effectId: t.kotDraws.effectId })
      .from(t.notifications)
      .leftJoin(t.kotDraws, eq(t.kotDraws.expenseId, t.notifications.expenseId))
      .where(and(...conds))
      .orderBy(desc(t.notifications.createdAt), desc(t.notifications.id))
      .limit(limit + 1)
    const page = rows.slice(0, limit)
    const items: NotificationItem[] = page.map(({ n, effectId }) => ({
      id: n.id,
      kind: n.kind,
      expenseId: n.expenseId,
      actorMemberId: n.actorMemberId,
      title: n.title,
      body: n.body,
      amountLine: n.amountLine,
      reactionId: n.reactionId,
      reactionText: n.reactionId ? reactionText(n.reactionId) : null,
      kotEffectId: effectId && isKotId(effectId) ? effectId : null,
      createdAt: n.createdAt,
      readAt: n.readAt,
      milestoneKey: n.kind === 'milestone' ? milestoneKeyOf(n.eventKey) : null,
      url: n.kind === 'expense_added' || n.kind === 'expense_updated' ? `/#/expense/${n.expenseId}` : '/#/',
    }))
    const last = page[page.length - 1]?.n
    const body: NotificationList = {
      memberId,
      items,
      unread: await unreadOf(db, memberId),
      nextCursor: rows.length > limit && last ? `${last.createdAt}|${last.id}` : null,
    }
    return c.json(body)
  })

  app.post('/api/notifications/read', async (c) => {
    const input = await parse(c, notificationReadSchema)
    const { db, trip, members } = await loadTrip(c)
    const memberId = await resolveMember(c, input.memberId, members.map((m) => m.id), db, trip.id)
    const now = new Date().toISOString()
    const base = [eq(t.notifications.recipientMemberId, memberId), isNull(t.notifications.readAt)]
    if (input.all) await db.update(t.notifications).set({ readAt: now }).where(and(...base))
    else for (const part of chunk(input.ids ?? [])) await db.update(t.notifications).set({ readAt: now }).where(and(...base, inArray(t.notifications.id, part)))
    return c.json({ ok: true, unread: await unreadOf(db, memberId) })
  })

  app.notFound((c) => c.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404))

  return app
}
