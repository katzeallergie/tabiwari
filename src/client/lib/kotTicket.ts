/** 記録の切符まわりの純粋なヘルパー（画面に依存しない） */
import { isKotId, KOT_EFFECTS, type KotDraw, type KotFound } from '@shared/kot'
import type { ConvStatus } from '@shared/calc'

export interface TicketChip {
  label: string
  tone: 'provisional' | 'pending'
}

/** 未確定の支出にだけ付く小さな印。暫定は「請求待ち」、換算待ちは「換算待ち」。確定済み・不明は null */
export function ticketChip(status: ConvStatus | undefined): TicketChip | null {
  if (status === 'provisional') return { label: '請求待ち', tone: 'provisional' }
  if (status === 'pending') return { label: '換算待ち', tone: 'pending' }
  return null
}

/** POST /api/expenses のレスポンスから抽選結果を取り出す。欠けている・壊れている場合は null（演出なし） */
export function parseKot(raw: unknown): KotDraw | null {
  if (typeof raw !== 'object' || raw === null) return null
  const kot = (raw as { kot?: unknown }).kot
  if (typeof kot !== 'object' || kot === null) return null
  const { effectId, fresh, firstTime } = kot as Record<string, unknown>
  if (typeof effectId !== 'string' || !isKotId(effectId)) return null
  if (typeof fresh !== 'boolean' || typeof firstTime !== 'boolean') return null
  return { effectId, fresh, firstTime }
}

/** 図鑑の発見数（知らない id や重複は数えない） */
export function discoveredCount(found: readonly Pick<KotFound, 'effectId' | 'count'>[]): number {
  return new Set(found.map((f) => f.effectId).filter(isKotId)).size
}

export const KOT_TOTAL = KOT_EFFECTS.length
