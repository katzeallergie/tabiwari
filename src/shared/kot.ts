/**
 * コット（猫）の演出カタログと抽選ロジック。サーバー（抽選・保存）とクライアント（再生・図鑑）で共有する。
 * effect の id は DB に保存されるため、一度公開した id は変更しない。
 */

export type KotSprite =
  | 'run'
  | 'walk'
  | 'idle'
  | 'peek'
  | 'jump'
  | 'sleep'
  | 'box'
  | 'receipt'
  | 'punch'
  | 'belly'
  | 'crown'
  | 'coin'
  | 'surf'
  | 'stretch'

/** スプライトの横並びのコマ数（各セル 256px 角） */
export const SPRITE_FRAMES: Record<KotSprite, number> = {
  run: 8,
  walk: 8,
  idle: 4,
  peek: 4,
  jump: 4,
  sleep: 4,
  box: 2,
  receipt: 2,
  punch: 2,
  belly: 2,
  crown: 2,
  coin: 2,
  surf: 2,
  stretch: 2,
}

export type KotMotion =
  | 'dash'
  | 'slide'
  | 'rise'
  | 'pop'
  | 'arc'
  | 'settle'
  | 'roll'
  | 'escape'
  | 'tap'
  | 'zoom'

/** 抽選の条件タグ。特別枠の候補に加わる */
export type KotCondition = 'morning' | 'night' | 'cash' | 'card'

/** 0 = 通常 / 1 = レア / 2 = 特別 */
export type KotTier = 0 | 1 | 2

export interface KotEffect {
  /** 保存される安定ID */
  id: string
  name: string
  sprite: KotSprite
  motion: KotMotion
  when?: KotCondition
  tier: KotTier
  /** 演出の長さ（ms）。通常 850 / レア 1250 / 特別 1650。最長 2 秒 */
  ms: number
}

type Row = readonly [id: string, name: string, sprite: KotSprite, motion: KotMotion, when?: KotCondition]

// 並び順が tier を決める: 先頭 10 件=通常、次の 6 件=レア、残り（条件付き 4 種を含む）=特別
const ROWS: readonly Row[] = [
  ['dash', '全力ダッシュ', 'run', 'dash'],
  ['stroll', 'おさんぽ', 'walk', 'slide'],
  ['hello', 'ひょっこり', 'peek', 'rise'],
  ['sit', 'ちょこん', 'idle', 'pop'],
  ['leap', 'ひとっとび', 'jump', 'arc'],
  ['nap', 'すやすや', 'sleep', 'settle'],
  ['paw', 'ハイタッチ', 'punch', 'pop'],
  ['flop', 'ごろん', 'belly', 'roll'],
  ['wake', 'のびのび', 'stretch', 'settle'],
  ['read', '明細チェック', 'receipt', 'rise'],
  ['parcel', '箱の中から', 'box', 'pop'],
  ['thief', 'レシート泥棒', 'receipt', 'escape'],
  ['bat', 'コインに夢中', 'coin', 'tap'],
  ['pounce', '猫パンチ', 'punch', 'tap'],
  ['tumble', 'へそ天すべり', 'belly', 'slide'],
  ['skate', 'カードサーフィン', 'surf', 'arc'],
  ['king', '王様コット', 'crown', 'rise'],
  ['parade', 'コット大行進', 'run', 'dash'],
  ['giant', 'どアップ！', 'peek', 'zoom'],
  ['royal', '王様の着地', 'crown', 'arc'],
  ['morning', '朝のあくび', 'stretch', 'rise', 'morning'],
  ['night', 'おやすみ', 'sleep', 'settle', 'night'],
  ['cash', '小銭ころころ', 'coin', 'slide', 'cash'],
  ['card', 'カードで出発', 'surf', 'escape', 'card'],
]

export const KOT_EFFECTS: readonly KotEffect[] = ROWS.map(([id, name, sprite, motion, when], i) => {
  const tier: KotTier = i < 10 ? 0 : i < 16 ? 1 : 2
  return { id, name, sprite, motion, ...(when ? { when } : {}), tier, ms: tier === 0 ? 850 : tier === 1 ? 1250 : 1650 }
})

export const KOT_TIER_LABEL: Record<KotTier, string> = { 0: 'いつもの', 1: 'めずらしい', 2: 'とくべつ' }

const BY_ID = new Map(KOT_EFFECTS.map((e) => [e.id, e]))

export function kotById(id: string): KotEffect | undefined {
  return BY_ID.get(id)
}

export function isKotId(id: string): boolean {
  return BY_ID.has(id)
}

/** 端末の現地時刻（0〜23）から時間帯タグ。5〜9 時台は morning、22〜4 時台は night、それ以外は null */
export function timeTag(hour: number): 'morning' | 'night' | null {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null
  if (hour >= 5 && hour <= 9) return 'morning'
  if (hour >= 22 || hour <= 4) return 'night'
  return null
}

/** 今回の支払い方法だけから決まるタグ（外貨ウォレットは対象外） */
export function methodTag(method: 'card' | 'cash' | 'wallet'): 'cash' | 'card' | null {
  return method === 'cash' ? 'cash' : method === 'card' ? 'card' : null
}

export function conditionTags(method: 'card' | 'cash' | 'wallet', localHour: number | undefined): KotCondition[] {
  const tags: KotCondition[] = []
  const m = methodTag(method)
  if (m) tags.push(m)
  const t = localHour === undefined ? null : timeTag(localHour)
  if (t) tags.push(t)
  return tags
}

/** 通常 70% / レア 25% / 特別 5%（グループ確率）。境界は roll < 0.7 → 通常、roll < 0.95 → レア */
export function tierOf(roll: number): KotTier {
  return roll < 0.7 ? 0 : roll < 0.95 ? 1 : 2
}

/**
 * 演出を 1 つ選ぶ。
 * - グループ（通常/レア/特別）を確率で決め、そのグループから一様に選ぶ
 * - 条件付きの 4 種は、条件タグが揃ったときだけ特別グループの候補に加わる
 * - recent（古い順）の直近 3 件は除外する。候補が尽きるときだけ除外しない
 * - 支出額は問わない
 */
export function pickKot(
  recent: readonly string[] = [],
  tags: readonly KotCondition[] = [],
  rng: () => number = Math.random,
): KotEffect {
  const tier = tierOf(rng())
  const pool = KOT_EFFECTS.filter((e) => e.tier === tier && (!e.when || tags.includes(e.when)))
  const last3 = recent.slice(-3)
  const fresh = pool.filter((e) => !last3.includes(e.id))
  const list = fresh.length > 0 ? fresh : pool
  const i = Math.min(list.length - 1, Math.floor(rng() * list.length))
  return list[i]
}

/** 登録成功のレスポンスに載る抽選結果 */
export interface KotDraw {
  effectId: string
  /** このリクエストで新しく抽選されたか。再送（同じ支出の再登録）では false で、再演しない */
  fresh: boolean
  /** この演出に初めて出会ったか（図鑑への新規追加） */
  firstTime: boolean
}

export interface KotFound {
  effectId: string
  count: number
}

/** GET /api/kot */
export interface KotCollection {
  found: KotFound[]
}
