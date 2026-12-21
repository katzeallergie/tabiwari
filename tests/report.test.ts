import { describe, expect, it } from 'vitest'
import { summarize } from '../src/shared/calc'
import { buildReport, classificationStatus, isFilterActive, UNCLASSIFIED, type Report, type ReportFilter } from '../src/shared/report'
import type { AppState, Area, Category, Exchange, Expense, Member, Tag } from '../src/shared/types'

const A = 'member-a'
const B = 'member-b'
const members: Member[] = [
  { id: A, name: 'たつひこ', sortOrder: 0 },
  { id: B, name: 'ちか', sortOrder: 1 },
]
const even = { [A]: 50, [B]: 50 }
const s6040 = { [A]: 60, [B]: 40 }

const area = (p: Partial<Area> & Pick<Area, 'id' | 'kind' | 'name'>): Area => ({
  parentId: null,
  flag: null,
  note: null,
  sortOrder: 0,
  archivedAt: null,
  ...p,
})
const AT = 'at'
const CZ = 'cz'
const VIENNA = 'vienna'
const PRAGUE = 'prague'
const COMMON = 'common'
const areas: Area[] = [
  area({ id: AT, kind: 'country', name: 'オーストリア', flag: '🇦🇹' }),
  area({ id: CZ, kind: 'country', name: 'チェコ', flag: '🇨🇿' }),
  area({ id: VIENNA, kind: 'city', name: 'ウィーン', parentId: AT }),
  area({ id: PRAGUE, kind: 'city', name: 'プラハ', parentId: CZ }),
  area({ id: COMMON, kind: 'common', name: '共通・移動', flag: '🌍' }),
]
const category = (id: string, name: string, extra: Partial<Category> = {}): Category => ({
  id,
  name,
  emoji: null,
  color: '#123456',
  sortOrder: 0,
  archivedAt: null,
  ...extra,
})
const FOOD = 'food'
const MOVE = 'move'
const categories: Category[] = [category(FOOD, '食費'), category(MOVE, '交通')]
const tag = (id: string, name: string, extra: Partial<Tag> = {}): Tag => ({ id, name, emoji: null, sortOrder: 0, archivedAt: null, lastUsedAt: null, ...extra })
const T1 = 't1'
const T2 = 't2'
const tags: Tag[] = [tag(T1, 'クリスマスマーケット'), tag(T2, 'お土産')]

let seq = 0
function exp(p: Partial<Expense>): Expense {
  seq += 1
  return {
    id: `e${seq}`,
    payerId: A,
    date: '2026-06-01',
    title: '',
    method: 'card',
    walletId: null,
    currency: 'JPY',
    amount: 1000,
    confirmedJpy: null,
    shares: even,
    areaId: null,
    categoryId: null,
    tagIds: [],
    version: 1,
    createdAt: `2026-06-01T00:00:${String(seq % 60).padStart(2, '0')}Z`,
    updatedAt: '',
    ...p,
  }
}
function exch(p: Partial<Exchange>): Exchange {
  seq += 1
  return {
    id: `x${seq}`,
    ownerId: A,
    date: '2026-05-30',
    jpyPaid: 30000,
    foreignAmount: 20000,
    currency: 'EUR',
    sourceWalletId: null,
    memo: '',
    version: 1,
    createdAt: '',
    updatedAt: '',
    ...p,
  }
}

// 現金は 2 回の両替（150円/€ と 180円/€）の加重平均 = 66000/40000 = 1.65円/セント で換算される
const exchanges = [exch({ jpyPaid: 30000, foreignAmount: 20000 }), exch({ jpyPaid: 36000, foreignAmount: 20000 })]

function fixture(): AppState {
  const expenses = [
    exp({ id: 'e1', date: '2026-06-01', amount: 1001, areaId: VIENNA, categoryId: FOOD, tagIds: [T1, T2] }),
    exp({ id: 'e2', date: '2026-06-03', method: 'cash', currency: 'EUR', amount: 10000, areaId: PRAGUE, categoryId: FOOD, tagIds: [T1] }),
    exp({ id: 'e3', date: '2026-06-03', method: 'cash', currency: 'EUR', amount: 5001, shares: s6040, areaId: COMMON, categoryId: MOVE }),
    exp({ id: 'e4', date: '2026-06-04', payerId: B, amount: 777, shares: s6040 }),
    // 暫定（カード請求額が未確定）
    exp({ id: 'e5', date: '2026-06-04', currency: 'EUR', amount: 1000, areaId: VIENNA, categoryId: FOOD }),
    // 換算待ち（CZK のレート・両替がない）
    exp({ id: 'e6', date: '2026-06-05', payerId: B, method: 'cash', currency: 'CZK', amount: 5000, areaId: PRAGUE, categoryId: FOOD }),
  ]
  return {
    trip: { id: 't', name: 'x' },
    members,
    wallets: [],
    expenses,
    exchanges,
    rates: [{ currency: 'EUR', rateMicro: 160_000_000 }],
    areas,
    categories,
    tags,
  }
}

const sum = (xs: { amount: number }[]) => xs.reduce((s, x) => s + x.amount, 0)

/** どの内訳も、合計が表示対象の総額に一致する（タグ別を除く） */
function expectTotalsMatch(r: Report) {
  const shown = r.summary.shown
  expect(sum(r.byCategory)).toBe(shown)
  expect(sum(r.byCountry)).toBe(shown)
  expect(sum(r.byCity)).toBe(shown)
  expect(sum(r.byDay)).toBe(shown)
  for (const c of r.byCountry) if (c.kind === 'country') expect(sum(c.cities)).toBe(c.amount)
  expect(r.byCategory.reduce((s, x) => s + x.count, 0)).toBe(r.summary.count)
  expect(r.byCountry.reduce((s, x) => s + x.count, 0)).toBe(r.summary.count)
  expect(r.byDay.reduce((s, x) => s + x.count, 0)).toBe(r.summary.count)
}

describe('レポート: 集計の整合', () => {
  it('総額 = 各人の負担額の合計。カテゴリ・国・都市・日の合計が総額と一致する（未分類・共通込み）', () => {
    const r = buildReport(fixture())
    // 確定 1001 + 16500 + 8252 + 777
    expect(r.summary.total).toBe(1001 + 16500 + 8252 + 777)
    expect(r.summary.byMember[A] + r.summary.byMember[B]).toBe(r.summary.total)
    expect(r.summary.shown).toBe(r.summary.total)
    expectTotalsMatch(r)
    expect(r.byCategory.map((c) => c.categoryId)).toContain(null) // 未分類
    expect(r.byCountry.map((c) => c.kind).sort()).toEqual(['common', 'country', 'country', 'none'])
    expect(r.byCity.map((c) => c.kind).sort()).toEqual(['city', 'city', 'common', 'none'])
  })

  it('50:50 以外の負担割合と端数処理: 各人の負担額は既存の splitAmount どおりで、合計が総額に一致', () => {
    const st = fixture()
    const s = summarize(st)
    const r = buildReport(st)
    // calc.ts の精算が持つ各人の負担額（owed）と同じ（firm = 確定+現金）
    expect(r.summary.byMember[A]).toBe(s.firm.members.find((m) => m.memberId === A)!.owed)
    expect(r.summary.byMember[B]).toBe(s.firm.members.find((m) => m.memberId === B)!.owed)
    expect(r.summary.total).toBe(s.firm.total)
    // 60:40 の 8252 円は A 4952 / B 3300（端数は固定順で配る）
    const e3 = r.items.find((i) => i.expense.id === 'e3')!
    expect(e3.parts).toEqual({ [A]: 4952, [B]: 3300 })
  })

  it('表示対象を切り替えると金額が切り替わり、内訳の合計は常にその対象の総額と一致する', () => {
    const st = fixture()
    const both = buildReport(st, { viewpoint: 'both' })
    const a = buildReport(st, { viewpoint: A })
    const b = buildReport(st, { viewpoint: B })
    expect(a.summary.shown).toBe(both.summary.byMember[A])
    expect(b.summary.shown).toBe(both.summary.byMember[B])
    expect(a.summary.shown + b.summary.shown).toBe(both.summary.total)
    expectTotalsMatch(a)
    expectTotalsMatch(b)
    // 支払者と負担者は別物: e4 は B が払ったが、A も 60% 負担している（777円の端数1円は固定順で A へ）
    expect(a.items.find((i) => i.expense.id === 'e4')!.amount).toBe(467)
  })

  it('支払者(payer)と負担者を混同しない: 支払者で絞っても負担額は負担割合で配分される', () => {
    const r = buildReport(fixture(), { filter: { payerIds: [B] }, viewpoint: A })
    expect(r.summary.count).toBe(1) // e4 のみ確定（e6 は換算待ち）
    expect(r.summary.total).toBe(777)
    expect(r.summary.shown).toBe(467)
  })
})

describe('レポート: 未確定の扱い', () => {
  it('暫定・換算待ちは総額・各分類に混ぜず、別枠で返す', () => {
    const r = buildReport(fixture())
    expect(r.summary.count).toBe(4)
    expect(r.summary.allCount).toBe(6)
    expect(r.unsettled.provisional.count).toBe(1)
    expect(r.unsettled.provisional.total).toBe(1600) // 1000セント × 160円/€ ÷ 100
    expect(r.unsettled.provisional.expenseIds).toEqual(['e5'])
    expect(r.unsettled.pending).toMatchObject({ count: 1, byCurrency: { CZK: 5000 }, expenseIds: ['e6'] })
    expect(r.unsettled.incomplete).toBe(true)
    const ids = r.byCategory.flatMap((c) => c.expenseIds)
    expect(ids).not.toContain('e5')
    expect(ids).not.toContain('e6')
    // 暫定を確定すると総額に入る
    const st = fixture()
    st.expenses = st.expenses.map((e) => (e.id === 'e5' ? { ...e, confirmedJpy: 1650 } : e))
    const r2 = buildReport(st)
    expect(r2.summary.total).toBe(r.summary.total + 1650)
    expect(r2.unsettled.provisional.count).toBe(0)
  })

  it('ホームの確定分の精算（firm）と総額が一致する', () => {
    const st = fixture()
    expect(buildReport(st).summary.total).toBe(summarize(st).firm.total)
  })

  it('未確定がなければ incomplete は false', () => {
    const st = fixture()
    st.expenses = st.expenses.filter((e) => e.id !== 'e5' && e.id !== 'e6')
    expect(buildReport(st).unsettled.incomplete).toBe(false)
  })
})

describe('レポート: 絞り込みで円換算額が変わらない', () => {
  it('複数レートの現金支出を絞り込んでも、支出ごとの円換算額は全体の換算と同じ', () => {
    const st = fixture()
    const all = buildReport(st)
    const jpyAll = new Map(all.items.map((i) => [i.expense.id, i.jpy]))
    expect(jpyAll.get('e2')).toBe(16500) // 加重平均レート（算術平均 165 ではなく 66000/40000）
    for (const f of [{ categoryIds: [FOOD] }, { cityIds: [PRAGUE] }, { methods: ['cash'] }, { payerIds: [A], dateFrom: '2026-06-03' }] as ReportFilter[]) {
      const r = buildReport(st, { filter: f })
      expect(r.items.length).toBeGreaterThan(0)
      for (const i of r.items) expect(i.jpy).toBe(jpyAll.get(i.expense.id))
    }
    // 絞り込んだ「支出だけ」から再計算すると両替が無いので換算できない = 再計算してはいけない
    const only = buildReport({ ...st, exchanges: [], expenses: st.expenses.filter((e) => e.id === 'e2') })
    expect(only.items[0].jpy).toBeNull()
  })

  it('分類は精算に影響しない（分類を外した状態と summarize が一致）', () => {
    const st = fixture()
    const stripped = { ...st, expenses: st.expenses.map((e) => ({ ...e, areaId: null, categoryId: null, tagIds: [] })) }
    expect(summarize(st).firm).toEqual(summarize(stripped).firm)
    expect(summarize(st).withProvisional).toEqual(summarize(stripped).withProvisional)
  })
})

describe('レポート: 絞り込み（同一内OR・条件間AND・1回だけ計上）', () => {
  const ids = (r: Report) => r.items.map((i) => i.expense.id).sort()

  it('カテゴリ・都市・国・日付・支払者・決済方法', () => {
    const st = fixture()
    expect(ids(buildReport(st, { filter: { categoryIds: [FOOD] } }))).toEqual(['e1', 'e2', 'e5', 'e6'])
    expect(ids(buildReport(st, { filter: { categoryIds: [UNCLASSIFIED] } }))).toEqual(['e4'])
    expect(ids(buildReport(st, { filter: { cityIds: [PRAGUE] } }))).toEqual(['e2', 'e6'])
    expect(ids(buildReport(st, { filter: { countryIds: [AT] } }))).toEqual(['e1', 'e5'])
    expect(ids(buildReport(st, { filter: { countryIds: [COMMON] } }))).toEqual(['e3'])
    expect(ids(buildReport(st, { filter: { cityIds: [UNCLASSIFIED] } }))).toEqual(['e4'])
    expect(ids(buildReport(st, { filter: { dateFrom: '2026-06-03', dateTo: '2026-06-04' } }))).toEqual(['e2', 'e3', 'e4', 'e5'])
    expect(ids(buildReport(st, { filter: { payerIds: [B] } }))).toEqual(['e4', 'e6'])
    expect(ids(buildReport(st, { filter: { methods: ['cash'] } }))).toEqual(['e2', 'e3', 'e6'])
  })

  it('同一条件内は OR、条件間は AND（例: プラハの食費、相手が払った交通費）', () => {
    const st = fixture()
    expect(ids(buildReport(st, { filter: { cityIds: [PRAGUE], categoryIds: [FOOD] } }))).toEqual(['e2', 'e6'])
    expect(ids(buildReport(st, { filter: { countryIds: [AT, CZ] } }))).toEqual(['e1', 'e2', 'e5', 'e6'])
    expect(ids(buildReport(st, { filter: { categoryIds: [MOVE], payerIds: [B] } }))).toEqual([])
    expect(ids(buildReport(st, { filter: { categoryIds: [MOVE], payerIds: [A] } }))).toEqual(['e3'])
    expect(ids(buildReport(st, { filter: { cityIds: [PRAGUE], methods: ['cash'], categoryIds: [FOOD, MOVE] } }))).toEqual(['e2', 'e6'])
  })

  it('複数タグの支出は絞り込んでも二重計上しない', () => {
    const st = fixture()
    const r = buildReport(st, { filter: { tagIds: [T1, T2] } })
    expect(ids(r)).toEqual(['e1', 'e2']) // e1 は両方のタグだが1回
    expect(r.summary.count).toBe(2)
    expect(r.summary.total).toBe(1001 + 16500)
    expectTotalsMatch(r)
  })

  it('タグ別は支出単位。タグ別の合計は総額を超えうるが、総額・他の内訳は二重計上されない', () => {
    const r = buildReport(fixture())
    const t1 = r.byTag.find((t) => t.tagId === T1)!
    const t2 = r.byTag.find((t) => t.tagId === T2)!
    expect(t1.amount).toBe(1001 + 16500)
    expect(t1.count).toBe(2)
    expect(t2.amount).toBe(1001)
    expect(r.byTag.map((t) => t.tagId)).toEqual([T1, T2]) // 金額降順
    expect(t1.amount + t2.amount).toBeGreaterThan(r.summary.total - r.untagged.amount) // 合算は総額にならない
    expect(r.untagged.amount).toBe(8252 + 777)
    expect(r.untagged.count).toBe(2)
    expect(r.summary.total).toBe(1001 + 16500 + 8252 + 777)
    // タグなしで絞る
    expect(ids(buildReport(fixture(), { filter: { tagIds: [UNCLASSIFIED] } }))).toEqual(['e3', 'e4', 'e5', 'e6'])
  })

  it('絞り込み条件の有効判定', () => {
    expect(isFilterActive(undefined)).toBe(false)
    expect(isFilterActive({ categoryIds: [] })).toBe(false)
    expect(isFilterActive({ dateFrom: '2026-06-01' })).toBe(true)
  })
})

describe('レポート: エリア別・日別', () => {
  it('国別に都市の内訳があり、共通・移動と未分類も対象', () => {
    const r = buildReport(fixture())
    const cz = r.byCountry.find((c) => c.key === CZ)!
    expect(cz.cities.map((c) => c.key)).toEqual([PRAGUE])
    expect(cz.amount).toBe(16500)
    expect(cz.flag).toBe('🇨🇿')
    const common = r.byCountry.find((c) => c.kind === 'common')!
    expect(common.amount).toBe(8252)
    expect(common.cities).toEqual([])
    expect(r.byCountry.find((c) => c.kind === 'none')!.amount).toBe(777)
    const prague = r.byCity.find((c) => c.key === PRAGUE)!
    expect(prague).toMatchObject({ countryId: CZ, countryName: 'チェコ', countryFlag: '🇨🇿' })
  })

  it('構成比は表示対象の総額に対する割合で、降順に並ぶ', () => {
    const r = buildReport(fixture())
    expect(r.byCategory.map((c) => c.amount)).toEqual([...r.byCategory.map((c) => c.amount)].sort((x, y) => y - x))
    expect(r.byCategory.reduce((s, c) => s + c.share, 0)).toBeCloseTo(1, 10)
  })

  it('日別は支出のない日も0で出す（旅行全体の最小日〜最大日）。絞り込んでも軸は変わらない', () => {
    const r = buildReport(fixture())
    expect(r.byDay.map((d) => d.date)).toEqual(['2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04', '2026-06-05'])
    expect(r.byDay[1]).toMatchObject({ amount: 0, count: 0, expenseIds: [] })
    expect(r.byDay[2].expenseIds).toEqual(['e2', 'e3'])
    const f = buildReport(fixture(), { filter: { categoryIds: [MOVE] } })
    expect(f.byDay).toHaveLength(5)
    expect(sum(f.byDay)).toBe(8252)
  })

  it('支出がないときは空の集計になる', () => {
    const st = { ...fixture(), expenses: [] as Expense[] }
    const r = buildReport(st)
    expect(r.summary).toMatchObject({ total: 0, count: 0, perDay: 0 })
    expect(r.summary.basis.kind).toBe('none')
    expect(r.byDay).toEqual([])
    expect(r.byCategory).toEqual([])
  })
})

describe('レポート: 1日平均と基準', () => {
  it('旅行期間が無ければ支出の最小日〜最大日を基準にする', () => {
    const r = buildReport(fixture())
    expect(r.summary.basis).toEqual({ kind: 'expenses', startDate: '2026-06-01', endDate: '2026-06-05', days: 5 })
    expect(r.summary.perDay).toBe(Math.round(r.summary.total / 5))
  })

  it('旅行期間があればそれを基準にし、終了日が無ければ今日まで', () => {
    const r = buildReport(fixture(), { tripPeriod: { start: '2026-05-31' }, today: '2026-06-09' })
    expect(r.summary.basis).toEqual({ kind: 'trip', startDate: '2026-05-31', endDate: '2026-06-09', days: 10 })
    const r2 = buildReport(fixture(), { tripPeriod: { start: '2026-06-01', end: '2026-06-02' } })
    expect(r2.summary.basis.days).toBe(2)
  })

  it('日付で絞ると基準の日数もその範囲との共通部分になる', () => {
    const r = buildReport(fixture(), { filter: { dateFrom: '2026-06-03', dateTo: '2026-06-04' } })
    expect(r.summary.basis).toMatchObject({ startDate: '2026-06-03', endDate: '2026-06-04', days: 2 })
    expect(r.summary.perDay).toBe(Math.round(r.summary.total / 2))
  })
})

describe('レポート: 名称変更・アーカイブ・不整合に強い', () => {
  it('名称変更・アーカイブ後も集計が壊れない（IDで紐付く）', () => {
    const st = fixture()
    const before = buildReport(st)
    st.categories = st.categories.map((c) => (c.id === FOOD ? { ...c, name: '食事（改名）', archivedAt: '2026-06-09T00:00:00Z' } : c))
    st.areas = st.areas.map((a) => (a.id === PRAGUE ? { ...a, name: 'プラハ旧市街', archivedAt: '2026-06-09T00:00:00Z' } : a))
    st.tags = st.tags.map((t) => (t.id === T1 ? { ...t, archivedAt: '2026-06-09T00:00:00Z' } : t))
    const after = buildReport(st)
    expect(after.summary.total).toBe(before.summary.total)
    const food = after.byCategory.find((c) => c.categoryId === FOOD)!
    expect(food).toMatchObject({ name: '食事（改名）', archived: true, amount: before.byCategory.find((c) => c.categoryId === FOOD)!.amount })
    expect(after.byCity.find((c) => c.key === PRAGUE)).toMatchObject({ name: 'プラハ旧市街', archived: true })
    expect(after.byTag.find((t) => t.tagId === T1)!.archived).toBe(true)
    expectTotalsMatch(after)
  })

  it('存在しない分類IDの支出は未分類として数える（合計は崩れない）', () => {
    const st = fixture()
    st.expenses = st.expenses.map((e) => (e.id === 'e1' ? { ...e, areaId: 'gone', categoryId: 'gone', tagIds: ['gone'] } : e))
    const r = buildReport(st)
    expectTotalsMatch(r)
    expect(r.byTag.map((t) => t.tagId)).toEqual([T1])
  })
})

describe('レポート: 分類状況', () => {
  it('エリア・カテゴリの分類済み件数（旅行全体。絞り込みの影響を受けない。タグは含めない）', () => {
    const st = fixture()
    expect(classificationStatus(st.expenses)).toEqual({ total: 6, areaClassified: 5, categoryClassified: 5 })
    const r = buildReport(st, { filter: { cityIds: [PRAGUE] } })
    expect(r.classification).toEqual({ total: 6, areaClassified: 5, categoryClassified: 5 })
  })
})
