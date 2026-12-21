import { describe, expect, it } from 'vitest'
import {
  categoryUsage,
  lastAreaKey,
  nextLastArea,
  readLastArea,
  recordLastArea,
  resolveLastArea,
  sortCategoriesByUsage,
  sortTagsByRecent,
  type KeyValueStore,
} from '../src/client/lib/classifyPrefs'
import type { Area, Category, Tag } from '../src/shared/types'

const area = (p: Partial<Area> & Pick<Area, 'id' | 'kind'>): Area => ({
  parentId: null,
  name: p.id,
  flag: null,
  note: null,
  sortOrder: 0,
  archivedAt: null,
  ...p,
})
const AT = area({ id: 'at', kind: 'country' })
const VIENNA = area({ id: 'vienna', kind: 'city', parentId: 'at' })
const PRAGUE = area({ id: 'prague', kind: 'city', parentId: 'cz' })
const COMMON = area({ id: 'common', kind: 'common' })
const areas = [AT, VIENNA, PRAGUE, COMMON]

function memStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  }
}

describe('エリアの前回値', () => {
  it('初回は未選択', () => {
    expect(readLastArea(memStore(), 't1', 'a', areas)).toBeNull()
  })

  it('新規登録の成功で都市を記憶し、次回の初期値になる', () => {
    const s = memStore()
    recordLastArea(s, 't1', 'a', 'vienna', areas)
    expect(readLastArea(s, 't1', 'a', areas)).toBe('vienna')
  })

  it('旅行ごと・入力者ごとに分かれる', () => {
    const s = memStore()
    recordLastArea(s, 't1', 'a', 'vienna', areas)
    recordLastArea(s, 't1', 'b', 'prague', areas)
    expect(readLastArea(s, 't1', 'a', areas)).toBe('vienna')
    expect(readLastArea(s, 't1', 'b', areas)).toBe('prague')
    expect(readLastArea(s, 't2', 'a', areas)).toBeNull()
    expect(lastAreaKey('t1', 'a')).not.toBe(lastAreaKey('t1', 'b'))
  })

  it('共通・移動や未選択で登録しても、最後の都市の記憶を上書きしない', () => {
    const s = memStore()
    recordLastArea(s, 't1', 'a', 'vienna', areas)
    recordLastArea(s, 't1', 'a', 'common', areas)
    recordLastArea(s, 't1', 'a', null, areas)
    expect(readLastArea(s, 't1', 'a', areas)).toBe('vienna')
    expect(nextLastArea('vienna', 'common', areas)).toBe('vienna')
    expect(nextLastArea(null, 'common', areas)).toBeNull()
  })

  it('記録しなければ変わらない（過去支出の編集・一括編集は recordLastArea を呼ばない）', () => {
    const s = memStore()
    recordLastArea(s, 't1', 'a', 'vienna', areas)
    // 過去支出の編集でプラハを選んでも、呼び出し側が記録しなければ前回値は変わらない
    expect(readLastArea(s, 't1', 'a', areas)).toBe('vienna')
  })

  it('アーカイブ済み・存在しない都市は引き継がない', () => {
    const s = memStore()
    recordLastArea(s, 't1', 'a', 'vienna', areas)
    const archived = areas.map((a) => (a.id === 'vienna' ? { ...a, archivedAt: '2026-06-01T00:00:00Z' } : a))
    expect(readLastArea(s, 't1', 'a', archived)).toBeNull()
    expect(resolveLastArea('gone', areas)).toBeNull()
    expect(resolveLastArea('at', areas)).toBeNull() // 国は支出に付けない
  })

  it('保存先が無い・壊れていても落ちない', () => {
    expect(readLastArea(null, 't1', 'a', areas)).toBeNull()
    recordLastArea(null, 't1', 'a', 'vienna', areas)
    const broken: KeyValueStore = {
      getItem: () => {
        throw new Error('x')
      },
      setItem: () => {
        throw new Error('x')
      },
      removeItem: () => {},
    }
    expect(readLastArea(broken, 't1', 'a', areas)).toBeNull()
    expect(() => recordLastArea(broken, 't1', 'a', 'vienna', areas)).not.toThrow()
  })
})

const tag = (id: string, sortOrder: number, lastUsedAt: string | null, archivedAt: string | null = null): Tag => ({
  id,
  name: id,
  emoji: null,
  sortOrder,
  archivedAt,
  lastUsedAt,
})

describe('最近使ったタグ順', () => {
  it('最近使った順、未使用は並び順、アーカイブ済みは除く（選択中は残す）', () => {
    const tags = [tag('a', 0, null), tag('b', 1, '2026-06-02T00:00:00Z'), tag('c', 2, '2026-06-03T00:00:00Z'), tag('d', 3, null), tag('x', 4, '2026-06-09T00:00:00Z', 'archived')]
    expect(sortTagsByRecent(tags).map((t) => t.id)).toEqual(['c', 'b', 'a', 'd'])
    expect(sortTagsByRecent(tags, ['x']).map((t) => t.id)).toEqual(['x', 'c', 'b', 'a', 'd'])
  })
})

const cat = (id: string, sortOrder: number, archivedAt: string | null = null): Category => ({
  id,
  name: id,
  emoji: null,
  color: '#000000',
  sortOrder,
  archivedAt,
})

describe('カテゴリの使用回数順', () => {
  it('使用回数の多い順、同数は並び順、アーカイブ済みは除く', () => {
    const cats = [cat('food', 0), cat('move', 1), cat('gift', 2), cat('old', 3, 'archived')]
    const exp = [{ categoryId: 'gift' }, { categoryId: 'gift' }, { categoryId: 'move' }, { categoryId: null }, { categoryId: 'old' }]
    expect(categoryUsage(exp).get('gift')).toBe(2)
    expect(sortCategoriesByUsage(cats, exp).map((c) => c.id)).toEqual(['gift', 'move', 'food'])
    expect(sortCategoriesByUsage(cats, exp, 'old').map((c) => c.id)).toEqual(['gift', 'move', 'old', 'food'])
  })

  it('使用実績がなければ並び順', () => {
    expect(sortCategoriesByUsage([cat('b', 1), cat('a', 0)], []).map((c) => c.id)).toEqual(['a', 'b'])
  })
})
