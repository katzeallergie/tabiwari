/**
 * 既存の支出へのコット割り当て（バックフィル）。
 * - kot_draws が無い支出にだけ、1 回だけ抽選結果を割り当てる。既に抽選済みの行は絶対に変えない
 * - 支出の日付順（古い順）に、通常と同じ pickKot（直近 3 件除外・条件タグ）と pickReaction（直近 10 件除外）で選ぶ
 * - kot_draws.created_at は支出の created_at、area_id は支出の area_id。backfilled = 1 を付ける
 * - 通知（notifications）も push も作らない
 * - 全支出が割り当て済みなら、支出を読み込まずに即座に { assigned: 0 } を返す
 */
import { and, asc, eq, sql } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'
import { convertExpense, exchangeStats } from '../shared/calc'
import { conditionTags, isKotId, pickKot } from '../shared/kot'
import type { Currency } from '../shared/money'
import { pickReaction, type ReactionContext } from '../shared/reactions'
import * as t from './db/schema'
import { loadSnapshot, localParts } from './notify'
import { rowToExpense } from './rows'

const RECENT_REACTIONS = 10
const RECENT_KOT = 3

export async function unassignedCount(db: DrizzleD1Database, tripId: string): Promise<number> {
  const r = await db
    .select({ n: sql<number>`count(*)` })
    .from(t.expenses)
    .where(and(eq(t.expenses.tripId, tripId), sql`NOT EXISTS (SELECT 1 FROM ${t.kotDraws} WHERE ${t.kotDraws.expenseId} = ${t.expenses.id})`))
  return Number(r[0]?.n ?? 0)
}

export async function backfillKot(db: DrizzleD1Database, tripId: string, rng: () => number = Math.random): Promise<{ assigned: number }> {
  if ((await unassignedCount(db, tripId)) === 0) return { assigned: 0 }

  const trip = (await db.select({ timezone: t.trips.timezone }).from(t.trips).where(eq(t.trips.id, tripId)))[0]
  const tz = trip?.timezone ?? null
  const snap = await loadSnapshot(db, tripId)
  const expenses = await db
    .select()
    .from(t.expenses)
    .where(eq(t.expenses.tripId, tripId))
    .orderBy(asc(t.expenses.date), asc(t.expenses.createdAt), asc(t.expenses.id))
  const draws = await db.select().from(t.kotDraws).orderBy(asc(t.kotDraws.seq))
  const drawOf = new Map(draws.map((d) => [d.expenseId, d]))
  const [cats, areas] = await Promise.all([
    db.select({ id: t.categories.id, name: t.categories.name }).from(t.categories).where(eq(t.categories.tripId, tripId)),
    db.select({ id: t.areas.id, name: t.areas.name }).from(t.areas).where(eq(t.areas.tripId, tripId)),
  ])
  const catName = new Map(cats.map((c) => [c.id, c.name]))
  const areaName = new Map(areas.map((a) => [a.id, a.name]))
  const rates: Partial<Record<Currency, number>> = Object.fromEntries(snap.rates.map((r) => [r.currency, r.rateMicro]))
  const stats = exchangeStats(snap.exchanges)

  // 登録順の通し番号（累計件数）と、現地の登録日ごとの件数
  const byCreated = [...expenses].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1))
  const rank = new Map<string, number>()
  const dayRank = new Map<string, number>()
  const perDay = new Map<string, number>()
  byCreated.forEach((e, i) => {
    rank.set(e.id, i + 1)
    const d = localParts(new Date(e.createdAt), tz).date
    const n = (perDay.get(d) ?? 0) + 1
    perDay.set(d, n)
    dayRank.set(e.id, n)
  })

  const recentEffects: string[] = []
  const recentMessages: string[] = []
  let assigned = 0
  for (const e of expenses) {
    const existing = drawOf.get(e.id)
    if (existing) {
      if (isKotId(existing.effectId)) recentEffects.push(existing.effectId)
      if (existing.messageId) recentMessages.push(existing.messageId)
      continue
    }
    const local = localParts(new Date(e.createdAt), tz)
    const conv = convertExpense(rowToExpense(e), stats, rates)
    const ctx: ReactionContext = {
      title: e.title,
      categoryName: e.categoryId ? (catName.get(e.categoryId) ?? null) : null,
      areaName: e.areaId ? (areaName.get(e.areaId) ?? null) : null,
      amountJpy: conv.jpy,
      localDate: local.date,
      localHour: local.hour,
      dayCount: dayRank.get(e.id) ?? 1,
      totalCount: rank.get(e.id) ?? 1,
      method: e.method,
    }
    const effect = pickKot(recentEffects.slice(-RECENT_KOT), conditionTags(e.method, local.hour, local.date), rng)
    const message = pickReaction(ctx, recentMessages.slice(-RECENT_REACTIONS), rng)
    const ins = await db
      .insert(t.kotDraws)
      .values({ expenseId: e.id, effectId: effect.id, createdAt: e.createdAt, messageId: message.id, areaId: e.areaId, backfilled: 1 })
      .onConflictDoNothing()
      .returning({ seq: t.kotDraws.seq })
    if (ins.length === 0) continue // 同時に割り当てられた。既存の行は変えない
    recentEffects.push(effect.id)
    recentMessages.push(message.id)
    assigned += 1
  }
  return { assigned }
}
