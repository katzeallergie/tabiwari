/**
 * 通知パイプライン: 支出・確定・両替の変更を受信者メンバーごとの通知にし、Web Push で送る。
 * 呼び出し側は「DB への書き込みが成功した後」に waitUntil で呼ぶ。ここの関数は例外を外に投げない。
 * - 重複通知の防止: notifications.event_key の UNIQUE + INSERT OR IGNORE。新しく入った行だけ送信する
 * - 金額・負担額は calc.ts の既存関数で求める（再実装しない）
 * - 購読・秘密情報・金額・支出名をログに出さない（エラーは種類だけ）
 */
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'
import { convertExpense, exchangeStats, settlementMessage, splitAmount, summarize } from '../shared/calc'
import { remainingCount } from '../shared/journey'
import { formatJpy, formatMoney, type Currency } from '../shared/money'
import { parsePushPrefs, type NotificationKind, type PushPayload, type PushPrefs } from '../shared/push'
import { pickReaction, reactionText, type Reaction, type ReactionContext } from '../shared/reactions'
import type { AppState, Exchange, Expense, Member } from '../shared/types'
import * as t from './db/schema'
import { recordSettlementMilestone } from './milestones'
import { rowToExchange, rowToExpense } from './rows'
import { sendWebPush, type PushResult, type VapidKeys } from './webpush'

export interface PushEnv {
  VAPID_PUBLIC_KEY?: string
  VAPID_PRIVATE_KEY?: string
  VAPID_SUBJECT?: string
}

export interface NotifyDeps {
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  reactionRng?: () => number
  now?: () => Date
}

export interface TripLite {
  id: string
  timezone: string | null
}

type Db = DrizzleD1Database

/** 支出の通知は数時間で古くなる。テスト通知は短く */
export const TTL_EXPENSE_SEC = 6 * 3600
export const TTL_TEST_SEC = 600
/** 一時失敗の再試行は最大 3 回（初回を含む）。待ち時間はバックオフ */
export const MAX_ATTEMPTS = 3
const BACKOFF_MS = [500, 1500]
const RECENT_REACTIONS = 10

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export function vapidFrom(env: PushEnv): VapidKeys | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null
  return { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT || 'https://tabiwari.kotcore.dev' }
}

function logFail(where: string, e: unknown): void {
  // エラーの種類だけ出す（メッセージ・スタック・入力・URL は出さない）
  console.error(`notify ${where} failed:`, e instanceof Error ? e.name : 'unknown')
}

const nowOf = (deps: NotifyDeps) => (deps.now ?? (() => new Date()))()

// ---- 旅行の現地日時 ----

export function localParts(d: Date, timezone: string | null): { date: string; hour: number } {
  const make = (tz: string) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(d)
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = make(timezone || 'UTC')
  } catch {
    parts = make('UTC')
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00'
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) % 24 }
}

// ---- 旅行の状態の読み込み ----

export interface Snapshot {
  members: Member[]
  expenses: Expense[]
  exchanges: Exchange[]
  rates: AppState['rates']
}

export async function loadSnapshot(db: Db, tripId: string): Promise<Snapshot> {
  const [members, ex, xc, rates] = await Promise.all([
    db.select().from(t.members).where(eq(t.members.tripId, tripId)).orderBy(asc(t.members.sortOrder)),
    db.select().from(t.expenses).where(eq(t.expenses.tripId, tripId)),
    db.select().from(t.exchanges).where(eq(t.exchanges.tripId, tripId)),
    db.select().from(t.rateSettings).where(eq(t.rateSettings.tripId, tripId)),
  ])
  return {
    members: members.map((m) => ({ id: m.id, name: m.name, sortOrder: m.sortOrder })),
    expenses: ex.map((r) => rowToExpense(r)),
    exchanges: xc.map(rowToExchange),
    rates: rates.map((r) => ({ currency: r.currency, rateMicro: r.rateMicro })),
  }
}

function summaryOf(s: Snapshot) {
  const state: AppState = {
    trip: { id: '', name: '' },
    members: s.members,
    wallets: [],
    expenses: s.expenses,
    exchanges: s.exchanges,
    rates: s.rates,
    areas: [],
    categories: [],
    tags: [],
  }
  return summarize(state)
}

/** 操作前の「未確定の残り」。精算完了の検出に使う。取得に失敗したら null（検出しない） */
export async function remainingBefore(db: Db, tripId: string): Promise<number | null> {
  try {
    return remainingCount(summaryOf(await loadSnapshot(db, tripId)).counts)
  } catch (e) {
    logFail('remaining', e)
    return null
  }
}

/** この操作をした端末の所有者メンバー。未登録・不明な端末は null（だれかが） */
export async function actorOf(db: Db, tripId: string, deviceId: string | undefined): Promise<string | null> {
  if (!deviceId) return null
  try {
    const d = (await db.select().from(t.pushDevices).where(and(eq(t.pushDevices.id, deviceId), eq(t.pushDevices.tripId, tripId))))[0]
    return d?.ownerMemberId ?? null
  } catch (e) {
    logFail('actor', e)
    return null
  }
}

// ---- ひとこと ----

async function recentReactionIds(db: Db, tripId: string): Promise<string[]> {
  const [fromNotes, fromDraws] = await Promise.all([
    db
      .select({ id: t.notifications.reactionId })
      .from(t.notifications)
      .where(and(eq(t.notifications.tripId, tripId), sql`${t.notifications.reactionId} IS NOT NULL`))
      .orderBy(desc(t.notifications.createdAt))
      .limit(RECENT_REACTIONS),
    db
      .select({ id: t.kotDraws.messageId })
      .from(t.kotDraws)
      .where(sql`${t.kotDraws.messageId} IS NOT NULL`)
      .orderBy(desc(t.kotDraws.seq))
      .limit(RECENT_REACTIONS),
  ])
  return [...new Set([...fromDraws, ...fromNotes].map((r) => r.id).filter((x): x is string => !!x))].slice(0, RECENT_REACTIONS * 2)
}

/** 抽選の文脈。日時は「登録時の旅行の現地日時」（過去日付の支出でも今の現地時刻） */
export async function reactionContext(db: Db, trip: TripLite, expense: Expense, snap: Snapshot, now: Date): Promise<ReactionContext> {
  const [cat, area] = await Promise.all([
    expense.categoryId ? db.select({ name: t.categories.name }).from(t.categories).where(eq(t.categories.id, expense.categoryId)) : Promise.resolve([]),
    expense.areaId ? db.select({ name: t.areas.name }).from(t.areas).where(eq(t.areas.id, expense.areaId)) : Promise.resolve([]),
  ])
  const rates: Partial<Record<Currency, number>> = Object.fromEntries(snap.rates.map((r) => [r.currency, r.rateMicro]))
  const conv = convertExpense(expense, exchangeStats(snap.exchanges), rates)
  const local = localParts(now, trip.timezone)
  const dayCount = snap.expenses.filter((e) => localParts(new Date(e.createdAt), trip.timezone).date === local.date).length
  return {
    title: expense.title,
    categoryName: cat[0]?.name ?? null,
    areaName: area[0]?.name ?? null,
    amountJpy: conv.jpy,
    localDate: local.date,
    localHour: local.hour,
    dayCount: Math.max(1, dayCount),
    totalCount: Math.max(1, snap.expenses.length),
    method: expense.method,
  }
}

/** 支出に対するひとことを 1 つ選ぶ（直近 10 件の重複は避ける） */
export async function chooseReaction(db: Db, deps: NotifyDeps, trip: TripLite, expense: Expense, snap: Snapshot): Promise<Reaction> {
  const ctx = await reactionContext(db, trip, expense, snap, nowOf(deps))
  return pickReaction(ctx, await recentReactionIds(db, trip.id), deps.reactionRng ?? Math.random)
}

// ---- 文面 ----

/** 「€32.00（¥5,600）｜あなたの負担 ¥2,800」。円換算できなければ円は出さない */
export function amountLineFor(expense: Expense, recipientId: string, snap: Snapshot): string {
  const rates: Partial<Record<Currency, number>> = Object.fromEntries(snap.rates.map((r) => [r.currency, r.rateMicro]))
  const conv = convertExpense(expense, exchangeStats(snap.exchanges), rates)
  const local = formatMoney(expense.amount, expense.currency)
  if (conv.jpy === null) return `${local}｜円換算は確定後`
  const mine = splitAmount(conv.jpy, expense.shares, snap.members.map((m) => m.id))[recipientId] ?? 0
  const mark = conv.status === 'provisional' ? '暫定 ' : ''
  const head = expense.currency === 'JPY' ? formatJpy(conv.jpy) : `${local}（${mark}${formatJpy(conv.jpy)}）`
  return `${head}｜あなたの負担 ${mark}${formatJpy(mine)}`
}

function composeBody(amountLine: string | null, reaction: string | null, prefs: { showAmount: boolean; showReaction: boolean }): string {
  const lines: string[] = []
  if (prefs.showAmount && amountLine) lines.push(amountLine)
  if (prefs.showReaction && reaction) lines.push(`🐾 ${reaction}`)
  return lines.join('\n')
}

function kindEnabled(p: PushPrefs, kind: NotificationKind): boolean {
  if (kind === 'expense_added') return p.notifyAdded
  if (kind === 'settlement_complete') return p.notifySettled
  return p.notifyChanged
}

// ---- 送信 ----

async function sendWithRetry(
  target: { endpoint: string; p256dh: string; auth: string },
  payload: PushPayload,
  vapid: VapidKeys,
  ttl: number,
  deps: NotifyDeps,
): Promise<PushResult> {
  const sleep = deps.sleep ?? defaultSleep
  let r: PushResult = 'retry'
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    r = await sendWebPush(target, JSON.stringify(payload), vapid, { ttl, urgency: 'normal', fetchImpl: deps.fetchImpl })
    if (r !== 'retry') return r
    if (i < MAX_ATTEMPTS - 1) await sleep(BACKOFF_MS[i] ?? 1500)
  }
  return r
}

async function sendAndRecord(
  db: Db,
  sub: typeof t.pushSubscriptions.$inferSelect,
  payload: PushPayload,
  vapid: VapidKeys,
  ttl: number,
  deps: NotifyDeps,
): Promise<PushResult> {
  const r = await sendWithRetry(sub, payload, vapid, ttl, deps)
  const nowIso = nowOf(deps).toISOString()
  try {
    if (r === 'ok') {
      await db.update(t.pushSubscriptions).set({ failureCount: 0, lastSuccessAt: nowIso }).where(eq(t.pushSubscriptions.endpoint, sub.endpoint))
    } else if (r === 'gone') {
      await db.delete(t.pushSubscriptions).where(eq(t.pushSubscriptions.endpoint, sub.endpoint))
    } else {
      await db
        .update(t.pushSubscriptions)
        .set({ failureCount: sql`${t.pushSubscriptions.failureCount} + 1`, lastFailureAt: nowIso })
        .where(eq(t.pushSubscriptions.endpoint, sub.endpoint))
    }
  } catch (e) {
    logFail('record', e)
  }
  return r
}

async function unreadCount(db: Db, memberId: string): Promise<number> {
  const r = await db
    .select({ n: sql<number>`count(*)` })
    .from(t.notifications)
    .where(and(eq(t.notifications.recipientMemberId, memberId), isNull(t.notifications.readAt)))
  return Number(r[0]?.n ?? 0)
}

// ---- 配信 ----

interface Dispatch {
  kind: NotificationKind
  trip: TripLite
  actor: string | null
  members: Member[]
  expenseId: string | null
  /** event_key の末尾に `:${recipientId}` を付ける */
  eventKeyBase: string
  title: string
  amountLineOf: (recipientId: string) => string | null
  reaction: Reaction | null
  url: string
}

async function dispatch(db: Db, env: PushEnv, deps: NotifyDeps, d: Dispatch): Promise<void> {
  const devices = await db.select().from(t.pushDevices).where(eq(t.pushDevices.tripId, d.trip.id))
  const prefsOf = new Map(devices.map((x) => [x.id, parsePushPrefs(x.prefs)]))
  const deviceIds = devices.map((x) => x.id)
  const subs = deviceIds.length > 0 ? await db.select().from(t.pushSubscriptions).where(inArray(t.pushSubscriptions.deviceId, deviceIds)) : []
  const vapid = vapidFrom(env)
  const nowIso = nowOf(deps).toISOString()

  for (const m of d.members) {
    const mine = devices.filter((x) => x.ownerMemberId === m.id)
    const isActor = d.actor !== null && m.id === d.actor
    // 操作者本人は、自分の操作も通知する設定の端末があるときだけ受信者になる
    if (isActor && !mine.some((x) => prefsOf.get(x.id)!.notifySelf && kindEnabled(prefsOf.get(x.id)!, d.kind))) continue

    const amountLine = d.amountLineOf(m.id)
    const fullBody = composeBody(amountLine, d.reaction?.text ?? null, { showAmount: true, showReaction: true })
    const inserted = await db
      .insert(t.notifications)
      .values({
        id: crypto.randomUUID(),
        tripId: d.trip.id,
        recipientMemberId: m.id,
        actorMemberId: d.actor,
        kind: d.kind,
        expenseId: d.expenseId,
        eventKey: `${d.eventKeyBase}:${m.id}`,
        title: d.title,
        amountLine,
        body: fullBody,
        reactionId: d.reaction?.id ?? null,
        createdAt: nowIso,
      })
      .onConflictDoNothing()
      .returning({ id: t.notifications.id })
    if (inserted.length === 0) continue // 重複（再送・同時リクエスト）。送らない
    if (!vapid) continue

    const unread = await unreadCount(db, m.id)
    const jobs: Promise<unknown>[] = []
    for (const dev of mine) {
      const prefs = prefsOf.get(dev.id)!
      if (!kindEnabled(prefs, d.kind)) continue
      if (isActor && !prefs.notifySelf) continue
      const payload: PushPayload = {
        title: d.title,
        body: composeBody(amountLine, d.reaction?.text ?? null, prefs),
        url: d.url,
        notificationId: inserted[0].id,
        unread,
        kind: d.kind,
      }
      for (const sub of subs.filter((s) => s.deviceId === dev.id)) jobs.push(sendAndRecord(db, sub, payload, vapid, TTL_EXPENSE_SEC, deps))
    }
    await Promise.all(jobs)
  }
}

const VERB: Record<'expense_added' | 'expense_updated' | 'expense_deleted', string> = {
  expense_added: '追加',
  expense_updated: '変更',
  expense_deleted: '削除',
}

function expenseName(e: Expense): string {
  return e.title.trim() || '支出'
}

export interface ExpenseEvent {
  kind: 'expense_added' | 'expense_updated' | 'expense_deleted'
  trip: TripLite
  /** 追加・変更は更新後、削除は削除前の内容 */
  expense: Expense
  actor: string | null
  /** 追加のとき、コットの抽選で確定済みのひとこと。登録者と受信者で同じになる */
  messageId?: string | null
}

/** 支出の追加・変更・削除の通知。例外は投げない */
export async function notifyExpenseEvent(db: Db, env: PushEnv, deps: NotifyDeps, ev: ExpenseEvent): Promise<void> {
  try {
    const snap = await loadSnapshot(db, ev.trip.id)
    let reaction: Reaction | null = null
    if (ev.messageId) {
      const text = reactionText(ev.messageId)
      if (text) reaction = { id: ev.messageId, text }
    }
    if (!reaction) reaction = await chooseReaction(db, deps, ev.trip, ev.expense, snap)
    const actorName = ev.actor ? (snap.members.find((m) => m.id === ev.actor)?.name ?? 'だれか') : 'だれか'
    await dispatch(db, env, deps, {
      kind: ev.kind,
      trip: ev.trip,
      actor: ev.actor,
      members: snap.members,
      expenseId: ev.expense.id,
      eventKeyBase: `${ev.expense.id}:${ev.kind}:${ev.expense.version}`,
      title: `${actorName}が${expenseName(ev.expense)}を${VERB[ev.kind]}しました`,
      amountLineOf: (rid) => amountLineFor(ev.expense, rid, snap),
      reaction,
      url: ev.kind === 'expense_deleted' ? '/#/' : `/#/expense/${ev.expense.id}`,
    })
  } catch (e) {
    logFail('expense', e)
  }
}

/** 通知する変更か: 金額・通貨 / 支払者 / 負担割合（メモ・名称・分類・タグ・日付・支払い方法のみは通知しない） */
export function isNotifiableChange(before: Expense, after: Expense, memberIds: string[]): boolean {
  if (before.amount !== after.amount || before.currency !== after.currency || before.payerId !== after.payerId) return true
  return memberIds.some((id) => (before.shares[id] ?? 0) !== (after.shares[id] ?? 0))
}

export interface SettlementEvent {
  trip: TripLite
  actor: string | null
  /** 操作前の未確定の残り（取得できなければ null = 検出しない） */
  before: number | null
  /** event_key 用: 引き金の種類（confirm / expense / exchange）、対象ID、その版 */
  source: string
  entityId: string
  version: number
  expenseId?: string | null
}

/** 精算完了（操作前の残りが正で、操作後に 0、支出が存在する）のときだけ通知する。例外は投げない */
export async function notifySettlementIfCompleted(db: Db, env: PushEnv, deps: NotifyDeps, ev: SettlementEvent): Promise<void> {
  try {
    if (ev.before === null || ev.before <= 0) return
    const snap = await loadSnapshot(db, ev.trip.id)
    const sum = summaryOf(snap)
    if (remainingCount(sum.counts) !== 0 || snap.expenses.length === 0) return
    const nameOf = (id: string) => snap.members.find((m) => m.id === id)?.name ?? ''
    await recordSettlementMilestone(db, ev.trip.id, ev.actor, ev.expenseId ?? null, nowOf(deps))
    await dispatch(db, env, deps, {
      kind: 'settlement_complete',
      trip: ev.trip,
      actor: ev.actor,
      members: snap.members,
      expenseId: ev.expenseId ?? null,
      eventKeyBase: `settlement:${ev.source}:${ev.entityId}:${ev.version}`,
      title: '未確定の支出がすべて確定しました',
      amountLineOf: (rid) => {
        const m = settlementMessage(sum.firm, rid, nameOf)
        return m.kind === 'none' ? '精算はありません' : `${m.text} ${formatJpy(m.amount)}`
      },
      reaction: null,
      url: '/#/',
    })
  } catch (e) {
    logFail('settlement', e)
  }
}

/** テスト通知（履歴には残さない。支出情報は含めない）。購読ごとの結果を返す */
export async function sendTestPush(db: Db, env: PushEnv, deps: NotifyDeps, trip: TripLite, device: typeof t.pushDevices.$inferSelect): Promise<PushResult[]> {
  const vapid = vapidFrom(env)
  if (!vapid) return []
  const subs = await db.select().from(t.pushSubscriptions).where(eq(t.pushSubscriptions.deviceId, device.id))
  const prefs = parsePushPrefs(device.prefs)
  const reaction = pickReaction(
    { title: 'テスト', categoryName: null, areaName: null, amountJpy: null, localDate: localParts(nowOf(deps), trip.timezone).date, localHour: 12, dayCount: 1, totalCount: 1, method: 'cash' },
    [],
    deps.reactionRng ?? Math.random,
  )
  const payload: PushPayload = {
    title: 'コットから、テスト通知です',
    body: composeBody('通知はちゃんと届いています', reaction.text, prefs),
    url: '/#/',
    notificationId: null,
    unread: await unreadCount(db, device.ownerMemberId),
    kind: 'test',
  }
  return Promise.all(subs.map((s) => sendAndRecord(db, s, payload, vapid, TTL_TEST_SEC, deps)))
}
