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

/**
 * 抽選の条件タグ。条件つきの演出は、タグが揃ったときだけ候補に加わる。
 * morning/night = 現地の時間帯、cash/card = 支払い方法、xmas = クリスマス期間（12/20〜26）、winter = 冬（12〜2 月）
 */
export type KotCondition = 'morning' | 'night' | 'cash' | 'card' | 'xmas' | 'winter'

/** 0 = Normal / 1 = Rare / 2 = Super Rare / 3 = Ultra Rare / 4 = Legendary */
export type KotTier = 0 | 1 | 2 | 3 | 4

export interface KotEffect {
  /** 保存される安定ID */
  id: string
  name: string
  sprite: KotSprite
  motion: KotMotion
  when?: KotCondition
  tier: KotTier
  /** 演出の長さ（ms）。Normal 850 / Rare 1250 / Super 1650 / Ultra 2000 / Legendary 2400。最長 2.5 秒以内 */
  ms: number
}

/** レア度ごとの演出の長さ（ms） */
export const KOT_TIER_MS: Record<KotTier, number> = { 0: 850, 1: 1250, 2: 1650, 3: 2000, 4: 2400 }

type Row = readonly [id: string, name: string, sprite: KotSprite, motion: KotMotion, tier: KotTier, when?: KotCondition]

// 並び順は抽選の候補順（グループの中は一様に選ぶ）。既存 24 種の id と順序は変えない。新しい演出は各グループの末尾に足す
const ROWS: readonly Row[] = [
  // Normal
  ['dash', '全力ダッシュ', 'run', 'dash', 0],
  ['stroll', 'おさんぽ', 'walk', 'slide', 0],
  ['hello', 'ひょっこり', 'peek', 'rise', 0],
  ['sit', 'ちょこん', 'idle', 'pop', 0],
  ['leap', 'ひとっとび', 'jump', 'arc', 0],
  ['nap', 'すやすや', 'sleep', 'settle', 0],
  ['paw', 'ハイタッチ', 'punch', 'pop', 0],
  ['flop', 'ごろん', 'belly', 'roll', 0],
  ['wake', 'のびのび', 'stretch', 'settle', 0],
  ['read', '明細チェック', 'receipt', 'rise', 0],
  // Rare
  ['parcel', '箱の中から', 'box', 'pop', 1],
  ['thief', 'レシート泥棒', 'receipt', 'escape', 1],
  ['bat', 'コインに夢中', 'coin', 'tap', 1],
  ['pounce', '猫パンチ', 'punch', 'tap', 1],
  ['tumble', 'へそ天すべり', 'belly', 'slide', 1],
  ['skate', 'カードサーフィン', 'surf', 'arc', 1],
  ['startle', 'びっくり！', 'idle', 'pop', 1],
  ['munch', 'もぐもぐ', 'idle', 'settle', 1],
  // Super Rare（条件つきは、タグが揃ったときだけ候補に入る）
  ['king', '王様コット', 'crown', 'rise', 2],
  ['parade', 'コット大行進', 'run', 'dash', 2],
  ['giant', 'どアップ！', 'peek', 'zoom', 2],
  ['suitcase', 'いってきます', 'punch', 'pop', 2],
  ['morning', '朝のあくび', 'stretch', 'rise', 2, 'morning'],
  ['night', 'おやすみ', 'sleep', 'settle', 2, 'night'],
  ['cash', '小銭ころころ', 'coin', 'slide', 2, 'cash'],
  ['card', 'カードで出発', 'surf', 'escape', 2, 'card'],
  ['snow', '雪あそび', 'punch', 'pop', 2, 'winter'],
  // Ultra Rare
  ['royal', '王様の着地', 'crown', 'arc', 3],
  ['castle', 'お城のコット', 'idle', 'rise', 3],
  ['santa', 'サンタコット', 'idle', 'pop', 3, 'xmas'],
  // Legendary
  ['legend', '伝説のコット', 'crown', 'rise', 4],
]

export const KOT_EFFECTS: readonly KotEffect[] = ROWS.map(([id, name, sprite, motion, tier, when]) => ({
  id,
  name,
  sprite,
  motion,
  ...(when ? { when } : {}),
  tier,
  ms: KOT_TIER_MS[tier],
}))

/** レア度の表示名（確率は図鑑にも出さない） */
export const KOT_TIER_LABEL: Record<KotTier, string> = { 0: 'ノーマル', 1: 'レア', 2: 'スーパーレア', 3: 'ウルトラレア', 4: 'レジェンド' }
/** 英語の短い名前（図鑑の見出しの添え字） */
export const KOT_TIER_EN: Record<KotTier, string> = { 0: 'Normal', 1: 'Rare', 2: 'Super Rare', 3: 'Ultra Rare', 4: 'Legendary' }
/** 並び順（図鑑は上からレア度の低い順） */
export const KOT_TIERS: readonly KotTier[] = [0, 1, 2, 3, 4]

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

/**
 * 日付（旅行の現地の YYYY-MM-DD）から季節のタグ。xmas は 12/20〜12/26、winter は 12〜2 月。
 * 日付が無い・壊れているときは空。
 */
export function seasonTags(localDate: string | undefined): KotCondition[] {
  const m = localDate === undefined ? null : /^\d{4}-(\d{2})-(\d{2})$/.exec(localDate)
  if (!m) return []
  const month = Number(m[1])
  const day = Number(m[2])
  if (month < 1 || month > 12 || day < 1 || day > 31) return []
  const tags: KotCondition[] = []
  if (month === 12 && day >= 20 && day <= 26) tags.push('xmas')
  if (month === 12 || month <= 2) tags.push('winter')
  return tags
}

/**
 * 抽選に渡す条件タグ。localDate（旅行の現地日付 YYYY-MM-DD）は省略可で、省略すると季節の演出は出ない（従来どおり）。
 * 呼び出し側は `pickKot(recent, conditionTags(method, localHour, localDate), rng)` と渡す。
 */
export function conditionTags(method: 'card' | 'cash' | 'wallet', localHour: number | undefined, localDate?: string): KotCondition[] {
  const tags: KotCondition[] = []
  const m = methodTag(method)
  if (m) tags.push(m)
  const t = localHour === undefined ? null : timeTag(localHour)
  if (t) tags.push(t)
  tags.push(...seasonTags(localDate))
  return tags
}

/** 確率: Normal 60% / Rare 25% / Super Rare 10% / Ultra Rare 4% / Legendary 1%。境界は 0.60 / 0.85 / 0.95 / 0.99 */
export function tierOf(roll: number): KotTier {
  return roll < 0.6 ? 0 : roll < 0.85 ? 1 : roll < 0.95 ? 2 : roll < 0.99 ? 3 : 4
}

/**
 * 演出を 1 つ選ぶ。
 * - レア度を確率で決め、そのレア度の候補から一様に選ぶ
 * - 条件つきの演出は、条件タグが揃ったときだけ候補に加わる
 * - recent（古い順）の直近 3 件は除外する。種類の少ないレア度（Legendary など）で候補が尽きるときは、除外をゆるめる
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
  /** 最初に出会った日時（kot_draws.created_at。バックフィル分は支出の登録日時） */
  firstAt: string
  /** 最初に出会った都市（エリアID・名前・国旗）。記録が無ければ null */
  firstAreaId: string | null
  firstAreaName: string | null
  firstAreaFlag: string | null
  /** 未確認の NEW（このメンバー/端末がまだ見ていない新規解放）。バックフィル由来だけの発見は常に false */
  firstSeen: boolean
}

/** GET /api/kot */
export interface KotCollection {
  found: KotFound[]
}
