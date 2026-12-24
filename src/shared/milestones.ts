/**
 * マイルストーン（旅の節目）のキーと、コットの口調の文言。サーバー（判定・通知）とクライアント（演出・一覧）で共有する。
 * キー: first_expense / new_area:{areaId} / count:{n} / kot:{pct} / settlement_complete
 */

/** 累計の登録件数の節目 */
export const COUNT_MILESTONES: readonly number[] = [10, 25, 50, 75, 100, 150, 200]
/** 図鑑の解放率（%）の節目 */
export const KOT_MILESTONES: readonly number[] = [25, 50, 75, 100]

export type MilestoneKind = 'first_expense' | 'new_area' | 'count' | 'kot' | 'settlement_complete'

export interface MilestoneMeta {
  /** new_area のとき: 都市名 */
  areaName?: string
}

export interface MilestoneAchieved {
  key: string
  text: string
}

export const FIRST_EXPENSE_KEY = 'first_expense'
export const SETTLEMENT_KEY = 'settlement_complete'
export const newAreaKey = (areaId: string): string => `new_area:${areaId}`
export const countKey = (n: number): string => `count:${n}`
export const kotKey = (pct: number): string => `kot:${pct}`

export interface ParsedMilestoneKey {
  kind: MilestoneKind
  /** count の件数 / kot の % */
  n?: number
  areaId?: string
}

/** キーを分解する。知らないキーは null */
export function parseMilestoneKey(key: string): ParsedMilestoneKey | null {
  if (key === FIRST_EXPENSE_KEY) return { kind: 'first_expense' }
  if (key === SETTLEMENT_KEY) return { kind: 'settlement_complete' }
  if (key.startsWith('new_area:') && key.length > 'new_area:'.length) return { kind: 'new_area', areaId: key.slice('new_area:'.length) }
  const m = /^(count|kot):(\d+)$/.exec(key)
  if (m) {
    const n = Number(m[2])
    if (m[1] === 'count' && COUNT_MILESTONES.includes(n)) return { kind: 'count', n }
    if (m[1] === 'kot' && KOT_MILESTONES.includes(n)) return { kind: 'kot', n }
  }
  return null
}

export function isMilestoneKey(key: string): boolean {
  return parseMilestoneKey(key) !== null
}

const FIRST: readonly string[] = ['最初の1件、ぼくが見届けました。', 'はじめの1件、たしかに受け取りました。']
const SETTLED: readonly string[] = ['ぜんぶ確定しました。おつかれさま。', '未確定がゼロになりました。ぼく、ちょっと誇らしい。']
const KOT_TEXT: Record<number, readonly string[]> = {
  25: ['図鑑の4分の1が、そろいました。', 'ぼくの図鑑、4分の1まで来ました。'],
  50: ['図鑑が半分そろいました。', 'ぼくの図鑑、ちょうど半分です。'],
  75: ['図鑑が4分の3そろいました。あと少し。', 'ぼくの図鑑、もうすぐ完成です。'],
  100: ['図鑑がぜんぶそろいました。ぼく、ぜんぶ見せました。', '図鑑、コンプリート。ふたりのおかげです。'],
}
const COUNT_TEXT: Record<number, readonly string[]> = {
  10: ['10件目。記録係として鼻が高いです。', '10件。ここまでの旅、ぜんぶ書いてあります。'],
  25: ['25件目。ノートがだいぶ分厚くなりました。', '25件。旅が進んでますね。'],
  50: ['50件目。ふたりとも、よく記録しました。', '50件。ぼくのしっぽも誇らしげです。'],
  75: ['75件目。記録係は元気です。', '75件。まだまだ付き合います。'],
  100: ['100件目。すごい。ほんとにすごい。', '100件。ぼく、ちょっと眠いけど見届けます。'],
  150: ['150件目。旅の記録が山のようです。', '150件。ここまで来たんですね。'],
  200: ['200件目。もう立派な旅の記録帳です。', '200件。ぼくの肉球もくたくたです。'],
}

/** 文字列から 0 以上の整数を決める（同じキーなら同じ文言になる） */
function hash(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return h
}

function pick(list: readonly string[], key: string): string {
  return list[hash(key) % list.length]
}

/**
 * 表示用の文言。知らないキーは null。new_area は meta.areaName が必要（無ければ「この街」）。
 * 同じキー・同じ meta なら常に同じ文言を返す（通知履歴と演出で食い違わない）。
 */
export function milestoneText(key: string, meta: MilestoneMeta = {}): string | null {
  const p = parseMilestoneKey(key)
  if (!p) return null
  switch (p.kind) {
    case 'first_expense':
      return pick(FIRST, key)
    case 'settlement_complete':
      return pick(SETTLED, key)
    case 'count':
      return pick(COUNT_TEXT[p.n ?? 0] ?? [], key)
    case 'kot':
      return pick(KOT_TEXT[p.n ?? 0] ?? [], key)
    case 'new_area': {
      const name = meta.areaName?.trim() || 'この街'
      return pick([`${name}で初めての支出。ようこそ、${name}。`, `${name}に着きましたね。最初の1件、見届けました。`], key)
    }
  }
}

/** 図鑑の解放率の節目 pct を満たすのに必要な解放数（総数 total の pct% 以上） */
export function kotNeeded(total: number, pct: number): number {
  return Math.ceil((total * pct) / 100)
}

/** GET /api/milestones の 1 件 */
export interface MilestoneItem {
  key: string
  text: string
  achievedAt: string
  memberId: string | null
  expenseId: string | null
  meta: MilestoneMeta
}

/** GET /api/milestones */
export interface MilestoneList {
  milestones: MilestoneItem[]
}
