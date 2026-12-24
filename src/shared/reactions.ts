/**
 * コットのひとこと。定義済みの文言（reactionData.ts）から条件に合うものを抽選する。
 * - 用途はユーザーが自由に作るので、カテゴリIDは使わず categoryName / title のキーワードで判定する
 * - 都市は areaName の部分一致で判定する（IDはハードコードしない）
 * - 同じ入力・同じ rng なら結果は決定的
 */
import {
  AMOUNT_THRESHOLDS,
  CITY_KEYWORDS,
  MILESTONES,
  MILESTONE_WINDOW,
  REACTION_DEFS,
  TIME_SLOTS,
  TRIP_DATE_RANGES,
  USE_KEYWORDS,
  type AmountTier,
  type CityKey,
  type DateKey,
  type ReactionDef,
  type TimeSlot,
  type UseKey,
} from './reactionData'

export interface ReactionContext {
  title: string
  categoryName: string | null
  areaName: string | null
  amountJpy: number | null
  /** 旅行の現地日付 YYYY-MM-DD */
  localDate: string
  localHour: number
  /** その日の登録件数（今回を含む） */
  dayCount: number
  /** 旅行の累計登録件数（今回を含む） */
  totalCount: number
  method: 'card' | 'cash' | 'wallet'
}

export interface Reaction {
  id: string
  text: string
}

/** 節目文言が出る確率（候補があるとき） */
const P_MILESTONE = 0.8
/** 日付限定文言が出る確率（候補があるとき） */
const P_DATE = 0.45
/** 通常時に条件付き文言を選ぶ確率（残りは汎用） */
const P_CONDITIONAL = 0.6

const BY_ID = new Map(REACTION_DEFS.map((d) => [d.id, d]))

export const REACTION_COUNT = REACTION_DEFS.length

export function allReactions(): readonly ReactionDef[] {
  return REACTION_DEFS
}

export function reactionText(id: string): string | null {
  return BY_ID.get(id)?.text ?? null
}

function norm(s: string | null | undefined): string {
  return (s ?? '').normalize('NFKC').toLowerCase()
}

function includesKeyword(haystack: string, kw: string): boolean {
  const k = kw.normalize('NFKC').toLowerCase()
  if (/^[\x20-\x7e]+$/.test(k)) {
    // ASCII語は単語境界で判定（"ice" が "service" に当たらないように）
    const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(?<![a-z0-9])${esc}(?![a-z0-9])`).test(haystack)
  }
  return haystack.includes(k)
}

export function detectUses(ctx: Pick<ReactionContext, 'title' | 'categoryName'>): Set<UseKey> {
  const text = `${norm(ctx.categoryName)} ${norm(ctx.title)}`
  const uses = new Set<UseKey>()
  for (const [use, kws] of Object.entries(USE_KEYWORDS) as [UseKey, readonly string[]][]) {
    if (kws.some((kw) => includesKeyword(text, kw))) uses.add(use)
  }
  return uses
}

export function detectCity(areaName: string | null): CityKey | null {
  const text = norm(areaName)
  if (!text) return null
  for (const [city, kws] of Object.entries(CITY_KEYWORDS) as [CityKey, readonly string[]][]) {
    if (kws.some((kw) => text.includes(kw.normalize('NFKC').toLowerCase()))) return city
  }
  return null
}

export function amountTier(amountJpy: number | null): AmountTier | null {
  if (amountJpy == null || !Number.isFinite(amountJpy) || amountJpy < 0) return null
  if (amountJpy >= AMOUNT_THRESHOLDS.high) return 'high'
  if (amountJpy >= AMOUNT_THRESHOLDS.large) return 'large'
  if (amountJpy < AMOUNT_THRESHOLDS.small) return 'small'
  return null
}

export function timeSlot(hour: number): TimeSlot | null {
  if (!Number.isFinite(hour)) return null
  const h = Math.floor(hour)
  for (const [slot, [from, to]] of Object.entries(TIME_SLOTS) as [TimeSlot, readonly [number, number]][]) {
    if (h >= from && h < to) return slot
  }
  return null
}

export function tripDateKey(localDate: string): DateKey | null {
  for (const [key, [from, to]] of Object.entries(TRIP_DATE_RANGES) as [DateKey, readonly [string, string]][]) {
    if (localDate >= from && localDate <= to) return key
  }
  return null
}

function milestoneHit(totalCount: number): number | null {
  for (const m of MILESTONES) {
    const width = m === 1 ? 1 : MILESTONE_WINDOW
    if (totalCount >= m && totalCount < m + width) return m
  }
  return null
}

interface Facts {
  uses: Set<UseKey>
  city: CityKey | null
  amount: AmountTier | null
  time: TimeSlot | null
  date: DateKey | null
  milestone: number | null
  dayFirst: boolean
  dayBusy: boolean
  method: ReactionContext['method']
}

function factsOf(ctx: ReactionContext): Facts {
  return {
    uses: detectUses(ctx),
    city: detectCity(ctx.areaName),
    amount: amountTier(ctx.amountJpy),
    time: timeSlot(ctx.localHour),
    date: tripDateKey(ctx.localDate),
    milestone: milestoneHit(ctx.totalCount),
    dayFirst: ctx.dayCount === 1 && ctx.localHour >= TIME_SLOTS.morning[0] && ctx.localHour < TIME_SLOTS.morning[1],
    dayBusy: ctx.dayCount >= 5,
    method: ctx.method,
  }
}

/** 定義の条件をすべて満たすか（条件なしの定義は常に true） */
function matches(d: ReactionDef, f: Facts): boolean {
  if (d.use && !f.uses.has(d.use)) return false
  if (d.amount && d.amount !== f.amount) return false
  if (d.time && d.time !== f.time) return false
  if (d.city && d.city !== f.city) return false
  if (d.date && d.date !== f.date) return false
  if (d.milestone != null && d.milestone !== f.milestone) return false
  if (d.day === 'first' && !f.dayFirst) return false
  if (d.day === 'busy' && !f.dayBusy) return false
  if (d.method && d.method !== f.method) return false
  return true
}

function isGeneric(d: ReactionDef): boolean {
  return !(d.use || d.amount || d.time || d.city || d.date || d.milestone != null || d.day || d.method)
}

function choose<T>(list: readonly T[], r: number): T {
  return list[Math.min(list.length - 1, Math.max(0, Math.floor(r * list.length)))]
}

/**
 * 抽選。節目 > 日付限定 > 条件付き(約60%) / 汎用(約40%) の順に判定し、
 * recentIds に含まれるものは避ける（候補が尽きたら避けるのをやめる）。
 */
export function pickReaction(
  ctx: ReactionContext,
  recentIds: readonly string[] = [],
  rng: () => number = Math.random,
): Reaction {
  const facts = factsOf(ctx)
  const recent = new Set(recentIds)
  const hit = REACTION_DEFS.filter((d) => matches(d, facts))
  const pools = (avoidRecent: boolean) => {
    const ok = (d: ReactionDef) => !avoidRecent || !recent.has(d.id)
    return {
      milestone: hit.filter((d) => d.milestone != null && ok(d)),
      date: hit.filter((d) => d.date && ok(d)),
      conditional: hit.filter((d) => !isGeneric(d) && d.milestone == null && !d.date && ok(d)),
      generic: hit.filter((d) => isGeneric(d) && ok(d)),
    }
  }

  let p = pools(true)
  if (p.milestone.length + p.date.length + p.conditional.length + p.generic.length === 0) p = pools(false)

  const rMilestone = rng()
  const rDate = rng()
  const rCond = rng()
  const rItem = rng()
  let list: ReactionDef[]
  if (p.milestone.length > 0 && rMilestone < P_MILESTONE) {
    list = p.milestone
  } else if (p.date.length > 0 && rDate < P_DATE) {
    list = p.date
  } else {
    const cond = p.conditional
    const wantCond = rCond < P_CONDITIONAL
    list = cond.length > 0 && (wantCond || p.generic.length === 0) ? cond : p.generic.length > 0 ? p.generic : cond
    if (list.length === 0) list = [...p.milestone, ...p.date]
  }
  const picked = choose(list, rItem)
  return { id: picked.id, text: picked.text }
}
