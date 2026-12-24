/** 図鑑の詳細・NEW・マイルストーン表示まわりの純粋なヘルパー（画面に依存しない） */
import { isMilestoneKey, SETTLEMENT_KEY, type MilestoneAchieved } from '@shared/milestones'
import type { KotFound } from '@shared/kot'

/** 旅の現地時間での「12月24日 18:05」。壊れた日時は null、不正なタイムゾーンは端末の時間で表示する */
export function formatFirstSeen(iso: string, timeZone?: string | null): string | null {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return null
  const parts = (tz: string | undefined) =>
    new Intl.DateTimeFormat('ja-JP', { timeZone: tz, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms))
  let p: Intl.DateTimeFormatPart[]
  try {
    p = parts(timeZone || undefined)
  } catch {
    p = parts(undefined)
  }
  const get = (type: string) => p.find((x) => x.type === type)?.value ?? ''
  return `${get('month')}月${get('day')}日 ${get('hour')}:${get('minute')}`
}

/** 初めて出会った都市「🇨🇿 プラハ」。名前が無ければ null（非表示） */
export function firstAreaLabel(f: Pick<KotFound, 'firstAreaName' | 'firstAreaFlag'>): string | null {
  const name = f.firstAreaName?.trim()
  if (!name) return null
  const flag = f.firstAreaFlag?.trim()
  return flag ? `${flag} ${name}` : name
}

/** 解放率（整数 %）。総数 0 は 0 */
export function unlockPercent(found: number, total: number): number {
  return total > 0 ? Math.min(100, Math.floor((found / total) * 100)) : 0
}

/** NEW の対象（未確認）の effectId */
export function newEffectIds(found: readonly Pick<KotFound, 'effectId' | 'firstSeen'>[]): string[] {
  return found.filter((f) => f.firstSeen === true).map((f) => f.effectId)
}

/** 既読にしたぶんの firstSeen を落とす（元は変更しない） */
export function withSeen<T extends Pick<KotFound, 'effectId' | 'firstSeen'>>(found: readonly T[], ids: readonly string[]): T[] {
  const s = new Set(ids)
  return found.map((f) => (s.has(f.effectId) && f.firstSeen ? { ...f, firstSeen: false } : f))
}

/** 切符に出すマイルストーン文言の上限。残りは通知履歴で見られる */
export const MAX_TICKET_MILESTONES = 2

/**
 * POST /api/expenses の milestones を、切符に出す文言（最大 2 件）に整える。
 * 壊れた要素・知らないキー・空文言は捨てる。精算完了は既存の完了演出があるので出さない（通知履歴だけ）。
 */
export function ticketMilestones(raw: unknown): string[] {
  if (typeof raw !== 'object' || raw === null) return []
  const list = (raw as { milestones?: unknown }).milestones
  if (!Array.isArray(list)) return []
  const out: string[] = []
  for (const m of list as Partial<MilestoneAchieved>[]) {
    if (typeof m !== 'object' || m === null) continue
    if (typeof m.key !== 'string' || !isMilestoneKey(m.key) || m.key === SETTLEMENT_KEY) continue
    const text = typeof m.text === 'string' ? m.text.trim() : ''
    if (text) out.push(text)
    if (out.length >= MAX_TICKET_MILESTONES) break
  }
  return out
}
