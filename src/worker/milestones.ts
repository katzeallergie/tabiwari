/**
 * マイルストーンの判定と記録。
 * - 同じ実績は milestones の UNIQUE(trip_id, key) + INSERT OR IGNORE で 1 回だけ
 * - 「今回の操作で達成した」ものだけを live とし、通知履歴（notifications, kind=milestone）を受信者全員に作る。push は送らない
 * - それ以前に達成済みだった節目（既存データ・バックフィル）は achieved_at を過去の日時にして、通知も演出も出さない
 */
import { asc, eq, sql } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'
import { KOT_EFFECTS, isKotId } from '../shared/kot'
import {
  COUNT_MILESTONES,
  FIRST_EXPENSE_KEY,
  KOT_MILESTONES,
  SETTLEMENT_KEY,
  countKey,
  kotKey,
  kotNeeded,
  milestoneText,
  newAreaKey,
  type MilestoneAchieved,
  type MilestoneMeta,
} from '../shared/milestones'
import * as t from './db/schema'

type Db = DrizzleD1Database

interface Candidate {
  key: string
  achievedAt: string
  expenseId: string | null
  live: boolean
  meta: MilestoneMeta
}

export interface EvaluateOptions {
  tripId: string
  memberIds: string[]
  /** この操作をしたメンバー（不明は null） */
  actor: string | null
  /** 今回新しく作られた支出。これが節目を作ったときだけ live。バックフィルでは null */
  newExpenseId: string | null
  /** 今回の抽選で図鑑に新しい演出が加わったか（通常の抽選のとき） */
  kotNew: boolean
  now: Date
}

async function insertMilestone(db: Db, tripId: string, c: Candidate, actor: string | null): Promise<boolean> {
  const r = await db
    .insert(t.milestones)
    .values({
      id: crypto.randomUUID(),
      tripId,
      key: c.key,
      achievedAt: c.achievedAt,
      memberId: c.live ? actor : null,
      expenseId: c.expenseId,
      meta: JSON.stringify(c.meta),
    })
    .onConflictDoNothing()
    .returning({ id: t.milestones.id })
  return r.length > 0
}

/**
 * 支出の登録数・都市・図鑑から、まだ記録されていない節目をすべて記録する。
 * 戻り値は「今回新しく達成した」節目（live）だけ。例外は呼び出し側で握りつぶすこと（登録は成功させる）。
 */
export async function evaluateMilestones(db: Db, o: EvaluateOptions): Promise<{ live: MilestoneAchieved[]; recorded: number }> {
  const [exps, areas, done, draws] = await Promise.all([
    db
      .select({ id: t.expenses.id, areaId: t.expenses.areaId, createdAt: t.expenses.createdAt })
      .from(t.expenses)
      .where(eq(t.expenses.tripId, o.tripId))
      .orderBy(asc(t.expenses.createdAt), asc(t.expenses.id)),
    db.select({ id: t.areas.id, kind: t.areas.kind, name: t.areas.name }).from(t.areas).where(eq(t.areas.tripId, o.tripId)),
    db.select({ key: t.milestones.key }).from(t.milestones).where(eq(t.milestones.tripId, o.tripId)),
    db
      .select({ effectId: t.kotDraws.effectId, firstAt: sql<string>`min(${t.kotDraws.createdAt})` })
      .from(t.kotDraws)
      .groupBy(t.kotDraws.effectId),
  ])
  const have = new Set(done.map((d) => d.key))
  const nowIso = o.now.toISOString()
  const cands: Candidate[] = []
  const add = (key: string, e: { id: string; createdAt: string } | null | undefined, meta: MilestoneMeta = {}) => {
    if (have.has(key) || !e) return
    const live = o.newExpenseId !== null && e.id === o.newExpenseId
    cands.push({ key, achievedAt: live ? nowIso : e.createdAt, expenseId: e.id, live, meta })
  }

  add(FIRST_EXPENSE_KEY, exps[0])

  // 新しい都市（kind が city のエリアだけ。共通・移動と未分類は対象外）
  const seenAreas = new Set<string>()
  const cityById = new Map(areas.filter((a) => a.kind === 'city').map((a) => [a.id, a]))
  for (const e of exps) {
    const a = e.areaId ? cityById.get(e.areaId) : undefined
    if (!a || seenAreas.has(a.id)) continue
    seenAreas.add(a.id)
    add(newAreaKey(a.id), e, { areaName: a.name })
  }

  for (const n of COUNT_MILESTONES) if (exps.length >= n) add(countKey(n), exps[n - 1])

  // 図鑑の解放率。n 番目の解放の日時を達成日時にする
  const unlocked = draws.filter((d) => isKotId(d.effectId)).sort((a, b) => (a.firstAt < b.firstAt ? -1 : a.firstAt > b.firstAt ? 1 : 0))
  for (const pct of KOT_MILESTONES) {
    const need = kotNeeded(KOT_EFFECTS.length, pct)
    const key = kotKey(pct)
    if (have.has(key) || unlocked.length < need) continue
    const live = o.kotNew && unlocked.length === need
    cands.push({ key, achievedAt: live ? nowIso : unlocked[need - 1].firstAt, expenseId: live ? o.newExpenseId : null, live, meta: {} })
  }

  const achieved: MilestoneAchieved[] = []
  let recorded = 0
  for (const c of cands) {
    const inserted = await insertMilestone(db, o.tripId, c, o.actor)
    if (!inserted) continue
    recorded += 1
    if (!c.live) continue
    const text = milestoneText(c.key, c.meta)
    if (!text) continue
    achieved.push({ key: c.key, text })
    await notifyMilestone(db, o, c.key, text, c.expenseId, nowIso)
  }
  return { live: achieved, recorded }
}

/** 通知履歴（アプリ内）にだけ残す。push は送らない */
async function notifyMilestone(db: Db, o: EvaluateOptions, key: string, text: string, expenseId: string | null, nowIso: string): Promise<void> {
  for (const memberId of o.memberIds) {
    await db
      .insert(t.notifications)
      .values({
        id: crypto.randomUUID(),
        tripId: o.tripId,
        recipientMemberId: memberId,
        actorMemberId: o.actor,
        kind: 'milestone',
        expenseId,
        eventKey: `milestone:${key}:${memberId}`,
        title: text,
        amountLine: null,
        body: '',
        reactionId: null,
        createdAt: nowIso,
      })
      .onConflictDoNothing()
  }
}

/**
 * 精算完了のマイルストーンを記録する（初回だけ）。通知は既存の settlement_complete 通知（push つき）が担うので、ここでは作らない。
 */
export async function recordSettlementMilestone(db: Db, tripId: string, actor: string | null, expenseId: string | null, now: Date): Promise<boolean> {
  return insertMilestone(db, tripId, { key: SETTLEMENT_KEY, achievedAt: now.toISOString(), expenseId, live: true, meta: {} }, actor)
}
