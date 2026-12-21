import { describe, expect, it } from 'vitest'
import { UNCLASSIFIED } from '../src/shared/report'
import type { Area, Category, Tag } from '../src/shared/types'
import { filterChips, parseView, toggleDay, toggleValue } from '../src/client/lib/reportView'

describe('toggleValue', () => {
  it('追加と解除ができ、空になった条件は外れる。元は変えない', () => {
    const a = {}
    const b = toggleValue(a, 'categoryIds', 'c1')
    expect(b).toEqual({ categoryIds: ['c1'] })
    expect(a).toEqual({})
    const c = toggleValue(b, 'categoryIds', 'c2')
    expect(c.categoryIds).toEqual(['c1', 'c2'])
    expect(toggleValue(toggleValue(c, 'categoryIds', 'c1'), 'categoryIds', 'c2')).toEqual({})
  })
})

describe('toggleDay', () => {
  it('同じ日をもう一度選ぶと解除、別の日なら置き換える', () => {
    const f = toggleDay({}, '2026-12-20')
    expect(f).toEqual({ dateFrom: '2026-12-20', dateTo: '2026-12-20' })
    expect(toggleDay(f, '2026-12-21')).toEqual({ dateFrom: '2026-12-21', dateTo: '2026-12-21' })
    expect(toggleDay(f, '2026-12-20')).toEqual({ dateFrom: null, dateTo: null })
  })
})

describe('filterChips', () => {
  const areas = [
    { id: 'at', kind: 'country', name: 'オーストリア', flag: '🇦🇹' },
    { id: 'vie', kind: 'city', name: 'ウィーン', parentId: 'at' },
  ] as unknown as Area[]
  const categories = [{ id: 'c1', name: '食費', emoji: '🍽', color: '#000000' }] as unknown as Category[]
  const tags = [{ id: 't1', name: 'クリスマスマーケット', emoji: null }] as unknown as Tag[]
  const ctx = { areas, categories, tags, members: [{ id: 'm1', name: 'ちか', sortOrder: 0 }] }

  it('条件を種類順にチップ化し、個別に解除できる', () => {
    const f = {
      countryIds: ['at'],
      categoryIds: ['c1', UNCLASSIFIED],
      tagIds: ['t1'],
      payerIds: ['m1'],
      methods: ['cash' as const],
      dateFrom: '2026-12-20',
      dateTo: '2026-12-20',
    }
    const chips = filterChips(f, ctx)
    expect(chips.map((c) => c.label)).toEqual(['🇦🇹オーストリア', '🍽食費', 'カテゴリ未分類', '#クリスマスマーケット', '12/20(日)', 'ちかが支払い', '現金'])
    expect(chips[1].remove(f).categoryIds).toEqual([UNCLASSIFIED])
    expect(chips[4].remove(f).dateFrom).toBeNull()
  })
})

describe('parseView', () => {
  it('壊れた値は初期状態に戻す', () => {
    expect(parseView('not json').viewpoint).toBe('both')
    expect(parseView(null).filter).toEqual({})
  })
  it('不正な決済方法は捨てる', () => {
    const v = parseView(JSON.stringify({ viewpoint: 'm1', filter: { methods: ['cash', 'x'], categoryIds: ['a', 3] }, areaMode: 'city' }))
    expect(v).toEqual({ viewpoint: 'm1', filter: { methods: ['cash'], categoryIds: ['a'] }, areaMode: 'city' })
  })
})
