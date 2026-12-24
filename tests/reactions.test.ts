import { describe, expect, it } from 'vitest'
import {
  REACTION_COUNT,
  allReactions,
  amountTier,
  detectCity,
  detectUses,
  pickReaction,
  reactionText,
  timeSlot,
  type ReactionContext,
} from '../src/shared/reactions'

const base: ReactionContext = {
  title: 'なにか',
  categoryName: null,
  areaName: null,
  amountJpy: 3000,
  localDate: '2026-12-22',
  localHour: 15,
  dayCount: 2,
  totalCount: 5,
  method: 'card',
}
const ctx = (o: Partial<ReactionContext> = {}): ReactionContext => ({ ...base, ...o })

function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 全候補を網羅するために rng を 0..1 で走査して出るIDを集める */
function collect(c: ReactionContext, recent: string[] = []): Set<string> {
  const ids = new Set<string>()
  for (let i = 0; i < 40; i++) {
    for (let j = 0; j < 40; j++) {
      const vals = [i / 40, j / 40, (i * 7) / 40 % 1, j / 40]
      let k = 0
      ids.add(pickReaction(c, recent, () => vals[k++ % 4]).id)
    }
  }
  return ids
}

const FORBIDDEN = [
  '使いすぎ', '使い過ぎ', '無駄', 'ムダ', '節約', '倹約', '浪費', '贅沢', '高すぎ', '高い', '控え', '我慢',
  '払いすぎ', 'どっち', 'どちら', '払って', '払え', '多すぎ', '減らし', '貧乏', '破産', '散財', 'ケチ', 'けち',
  '借金', 'せいで', '反省', 'ダメ', 'だめ', '足りない', '赤字', '怒', 'ずるい', '損',
]

describe('定義データ', () => {
  const defs = allReactions()
  it('150種以上ある', () => {
    expect(REACTION_COUNT).toBeGreaterThanOrEqual(150)
    expect(defs.length).toBe(REACTION_COUNT)
  })
  it('IDは一意で、reactionText で引ける', () => {
    expect(new Set(defs.map((d) => d.id)).size).toBe(defs.length)
    for (const d of defs) expect(reactionText(d.id)).toBe(d.text)
    expect(reactionText('nope-999')).toBeNull()
  })
  it('文言は1行に収まる長さ（最長40字、目安30字）', () => {
    for (const d of defs) {
      expect(d.text.length, d.text).toBeLessThanOrEqual(40)
      expect(d.text.length, d.text).toBeGreaterThan(3)
      expect(d.text, d.id).not.toMatch(/\n/)
    }
  })
  it('絵文字を含まない', () => {
    for (const d of defs) expect(d.text, d.id).not.toMatch(/\p{Extended_Pictographic}/u)
  })
  it('禁止語（責める・節約強要・比較）を含まない', () => {
    for (const d of defs) for (const w of FORBIDDEN) expect(d.text, `${d.id}: ${w}`).not.toContain(w)
  })
  it('猫語「にゃ」を多用しない', () => {
    expect(defs.filter((d) => d.text.includes('にゃ')).length).toBeLessThanOrEqual(5)
  })
  it('水増しがない: 正規化した文言が重複せず、語尾違いだけのペアがない', () => {
    const stem = (t: string) => t.replace(/[。、！？!?…\s]/g, '').replace(/(だね|だよ|かな|よね|です|ます|ね|よ|な|わ|ぞ)+$/, '')
    const stems = defs.map((d) => stem(d.text))
    expect(new Set(stems).size).toBe(stems.length)
    const prefixes = new Map<string, string>()
    for (const d of defs) {
      const p = stem(d.text).slice(0, 7)
      expect(prefixes.has(p), `${d.id} と ${prefixes.get(p)} の出だしが同じ: ${d.text}`).toBe(false)
      prefixes.set(p, d.id)
    }
  })
  it('用途別・都市別・日付・節目・時間帯が揃っている', () => {
    const has = (f: (d: (typeof defs)[number]) => unknown) => defs.filter(f).length
    for (const use of ['food', 'alcohol', 'cafe', 'transport', 'lodging', 'sight', 'souvenir', 'shopping', 'other'] as const)
      expect(has((d) => d.use === use), use).toBeGreaterThanOrEqual(5)
    for (const city of ['vienna', 'prague', 'dresden', 'berlin', 'munich', 'fussen', 'salzburg', 'hallstatt'] as const)
      expect(has((d) => d.city === city), city).toBeGreaterThanOrEqual(3)
    for (const t of ['morning', 'noon', 'evening', 'night', 'late'] as const) expect(has((d) => d.time === t)).toBeGreaterThanOrEqual(3)
    for (const a of ['small', 'large', 'high'] as const) expect(has((d) => d.amount === a)).toBeGreaterThanOrEqual(5)
    expect(has((d) => d.date === 'xmas')).toBeGreaterThanOrEqual(5)
    expect(has((d) => d.milestone != null)).toBeGreaterThanOrEqual(15)
    expect(has((d) => !d.use && !d.amount && !d.time && !d.city && !d.date && d.milestone == null && !d.day && !d.method)).toBeGreaterThanOrEqual(30)
  })
})

describe('条件判定', () => {
  it('カテゴリ名と支出名のキーワードで用途を判定する（IDに依存しない）', () => {
    expect(detectUses({ title: 'x', categoryName: '食事' }).has('food')).toBe(true)
    expect(detectUses({ title: 'ソーセージ', categoryName: null }).has('food')).toBe(true)
    expect(detectUses({ title: 'グリューワイン', categoryName: null }).has('alcohol')).toBe(true)
    expect(detectUses({ title: 'ザッハトルテ', categoryName: 'おやつ' }).has('cafe')).toBe(true)
    expect(detectUses({ title: 'ICE 切符', categoryName: '移動' }).has('transport')).toBe(true)
    expect(detectUses({ title: 'ホテル', categoryName: null }).has('lodging')).toBe(true)
    expect(detectUses({ title: '美術館 入場', categoryName: null }).has('sight')).toBe(true)
    expect(detectUses({ title: 'マグネット', categoryName: 'お土産' }).has('souvenir')).toBe(true)
    expect(detectUses({ title: 'クリスマスマーケット', categoryName: null }).has('market')).toBe(true)
    expect(detectUses({ title: 'ＩＣＥ', categoryName: null }).has('transport')).toBe(true)
  })
  it('ASCII語は単語境界で判定する', () => {
    expect(detectUses({ title: 'service charge', categoryName: null }).has('transport')).toBe(false)
    expect(detectUses({ title: 'business', categoryName: null }).has('transport')).toBe(false)
    expect(detectUses({ title: 'ハンバーガー', categoryName: null }).has('alcohol')).toBe(false)
  })
  it('不明な用途は何も判定されない', () => {
    expect(detectUses({ title: 'あれ', categoryName: 'よくわからない' }).size).toBe(0)
  })
  it('エリア名の文字列一致で都市を判定する', () => {
    expect(detectCity('ウィーン')).toBe('vienna')
    expect(detectCity('ウィーン市内')).toBe('vienna')
    expect(detectCity('Salzburg')).toBe('salzburg')
    expect(detectCity('ハルシュタット')).toBe('hallstatt')
    expect(detectCity('フュッセン')).toBe('fussen')
    expect(detectCity('ミュンヘン')).toBe('munich')
    expect(detectCity('どこか')).toBeNull()
    expect(detectCity(null)).toBeNull()
  })
  it('金額の段階（nullなら条件なし）', () => {
    expect(amountTier(null)).toBeNull()
    expect(amountTier(500)).toBe('small')
    expect(amountTier(3000)).toBeNull()
    expect(amountTier(10000)).toBe('large')
    expect(amountTier(50000)).toBe('high')
  })
  it('時間帯', () => {
    expect(timeSlot(2)).toBe('late')
    expect(timeSlot(8)).toBe('morning')
    expect(timeSlot(12)).toBe('noon')
    expect(timeSlot(17)).toBe('evening')
    expect(timeSlot(21)).toBe('night')
    expect(timeSlot(0)).toBe('late')
    expect(timeSlot(23)).toBe('night')
  })
})

describe('pickReaction', () => {
  const defs = new Map(allReactions().map((d) => [d.id, d]))

  it('用途キーワードに合う場合、その用途の文言が出うる', () => {
    const ids = collect(ctx({ title: 'ランチ', categoryName: '食事' }))
    expect([...ids].some((id) => defs.get(id)?.use === 'food')).toBe(true)
    // 他の用途の文言は出ない
    expect([...ids].some((id) => defs.get(id)?.use && defs.get(id)?.use !== 'food')).toBe(false)
  })
  it('エリア名で都市別文言が出うる。別の都市は出ない', () => {
    const ids = collect(ctx({ areaName: 'プラハ' }))
    expect([...ids].some((id) => defs.get(id)?.city === 'prague')).toBe(true)
    expect([...ids].some((id) => defs.get(id)?.city && defs.get(id)?.city !== 'prague')).toBe(false)
  })
  it('時間帯・金額・件数の条件', () => {
    expect([...collect(ctx({ localHour: 1, amountJpy: 100 }))].some((id) => defs.get(id)?.time === 'late')).toBe(true)
    expect([...collect(ctx({ amountJpy: 50000 }))].some((id) => defs.get(id)?.amount === 'high')).toBe(true)
    expect([...collect(ctx({ amountJpy: null }))].some((id) => defs.get(id)?.amount)).toBe(false)
    expect([...collect(ctx({ dayCount: 6 }))].some((id) => defs.get(id)?.day === 'busy')).toBe(true)
    expect([...collect(ctx({ dayCount: 3 }))].some((id) => defs.get(id)?.day === 'busy')).toBe(false)
    expect([...collect(ctx({ dayCount: 1, localHour: 8 }))].some((id) => defs.get(id)?.day === 'first')).toBe(true)
    expect([...collect(ctx({ dayCount: 1, localHour: 20 }))].some((id) => defs.get(id)?.day === 'first')).toBe(false)
  })
  it('累計件数の節目で特別な文言が出る。節目でなければ出ない', () => {
    for (const [n, m] of [[1, 1], [10, 10], [25, 25], [50, 50], [100, 100], [200, 200]] as const) {
      const ids = collect(ctx({ totalCount: n }))
      expect([...ids].some((id) => defs.get(id)?.milestone === m), String(n)).toBe(true)
    }
    expect([...collect(ctx({ totalCount: 7 }))].some((id) => defs.get(id)?.milestone != null)).toBe(false)
    expect([...collect(ctx({ totalCount: 12 }))].some((id) => defs.get(id)?.milestone != null)).toBe(false)
  })
  it('日付限定: クリスマス期間だけ出る', () => {
    for (const d of ['2026-12-24', '2026-12-25', '2026-12-26']) {
      expect([...collect(ctx({ localDate: d }))].some((id) => defs.get(id)?.date === 'xmas'), d).toBe(true)
    }
    for (const d of ['2026-12-23', '2026-12-27', '2025-12-25', '2027-12-25', '2026-07-01']) {
      expect([...collect(ctx({ localDate: d }))].some((id) => defs.get(id)?.date === 'xmas'), d).toBe(false)
    }
    expect([...collect(ctx({ localDate: '2026-12-28' }))].some((id) => defs.get(id)?.date === 'preReturn')).toBe(true)
    expect([...collect(ctx({ localDate: '2026-12-29' }))].some((id) => defs.get(id)?.date === 'return')).toBe(true)
    expect([...collect(ctx({ localDate: '2026-12-27' }))].some((id) => defs.get(id)?.date === 'return' || defs.get(id)?.date === 'preReturn')).toBe(false)
  })
  it('支払方法の条件', () => {
    expect([...collect(ctx({ method: 'cash' }))].some((id) => defs.get(id)?.method === 'cash')).toBe(true)
    expect([...collect(ctx({ method: 'cash' }))].some((id) => defs.get(id)?.method === 'card')).toBe(false)
    expect([...collect(ctx({ method: 'wallet' }))].some((id) => defs.get(id)?.method)).toBe(false)
  })
  it('判定できない用途は汎用か、用途以外の条件のみ', () => {
    const c = ctx({ title: 'あれ', categoryName: 'ふしぎ', amountJpy: 3000, localHour: 16, dayCount: 2, totalCount: 7 })
    for (const id of collect(c)) {
      const d = defs.get(id)!
      expect(d.use, id).toBeUndefined()
    }
    // 条件がすべて外れる文脈では汎用だけ
    const none = ctx({ title: 'あれ', categoryName: null, amountJpy: null, localHour: 17.5 + 0, method: 'wallet', dayCount: 2, totalCount: 7 })
    for (const id of collect({ ...none, localHour: 99 })) expect(id.startsWith('gen-'), id).toBe(true)
  })
  it('直近の履歴を避ける。候補が尽きたら緩める', () => {
    const c = ctx({ title: 'あれ', localHour: 99, amountJpy: null, method: 'wallet' })
    const generic = allReactions().filter((d) => d.id.startsWith('gen-')).map((d) => d.id)
    const recent = generic.slice(0, 10)
    for (const id of collect(c, recent)) expect(recent).not.toContain(id)
    // 全部が履歴 → 緩めて何かは返す
    const r = pickReaction(c, generic, seeded(1))
    expect(generic).toContain(r.id)
  })
  it('連続抽選で直近10件と重ならない', () => {
    const rng = seeded(42)
    const recent: string[] = []
    for (let i = 0; i < 200; i++) {
      const r = pickReaction(ctx({ title: 'ランチ', categoryName: '食事', areaName: 'ウィーン', totalCount: i + 1, dayCount: (i % 6) + 1 }), recent.slice(0, 10), rng)
      expect(recent.slice(0, 10)).not.toContain(r.id)
      recent.unshift(r.id)
    }
  })
  it('同じ入力・同じ rng で決定的', () => {
    const c = ctx({ title: 'ビール', areaName: 'ミュンヘン', localDate: '2026-12-25' })
    for (let s = 1; s <= 20; s++) {
      expect(pickReaction(c, ['gen-001'], seeded(s))).toEqual(pickReaction(c, ['gen-001'], seeded(s)))
    }
  })
  it('条件一致があるとき、条件付きが約6割・汎用が約4割', () => {
    const c = ctx({ title: 'ランチ', categoryName: '食事' })
    const rng = seeded(7)
    let cond = 0
    const N = 3000
    for (let i = 0; i < N; i++) if (!pickReaction(c, [], rng).id.startsWith('gen-')) cond++
    expect(cond / N).toBeGreaterThan(0.5)
    expect(cond / N).toBeLessThan(0.7)
  })
  it('条件なしなら汎用のみ。返るテキストは定義と一致', () => {
    const r = pickReaction(ctx({ amountJpy: null, localHour: 99, method: 'wallet' }), [], seeded(3))
    expect(r.id.startsWith('gen-')).toBe(true)
    expect(reactionText(r.id)).toBe(r.text)
  })
})
