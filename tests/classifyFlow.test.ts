import { describe, expect, it } from 'vitest'
import {
  applied,
  assignedCount,
  back,
  buildFlowQueue,
  canBack,
  currentId,
  initFlow,
  isFinished,
  progress,
  remainingSkipped,
  skip,
} from '../src/client/lib/classifyFlow'

const e = (id: string, date: string, createdAt: string, categoryId: string | null = null) => ({ id, date, createdAt, categoryId })

describe('連続分類のキュー', () => {
  it('カテゴリ未設定だけを、古い日付から新しい日付へ（同じ日は登録順）', () => {
    const q = buildFlowQueue([
      e('c', '2026-12-21', '2026-12-21T00:00:00Z'),
      e('done', '2026-12-18', '2026-12-18T00:00:00Z', 'cat'),
      e('b', '2026-12-20', '2026-12-20T05:00:00Z'),
      e('a', '2026-12-20', '2026-12-20T01:00:00Z'),
    ])
    expect(q).toEqual(['a', 'b', 'c'])
  })
})

describe('連続分類の状態遷移', () => {
  const s0 = initFlow(['a', 'b', 'c'])

  it('進捗は 1/3 から始まり、分類すると次へ進む', () => {
    expect(progress(s0)).toEqual({ n: 1, total: 3 })
    const s1 = applied(s0, 'a', 'cat1')
    expect(currentId(s1)).toBe('b')
    expect(progress(s1)).toEqual({ n: 2, total: 3 })
    expect(s1.assigned).toEqual({ a: 'cat1' })
  })

  it('二重送信・古い応答（今の支出と違う id）は無視する', () => {
    const s1 = applied(s0, 'a', 'cat1')
    expect(applied(s1, 'a', 'cat2')).toBe(s1)
    expect(s1.assigned.a).toBe('cat1')
  })

  it('スキップは分類を付けずに進み、残りとして数える', () => {
    const s = skip(applied(s0, 'a', 'x'))
    expect(currentId(s)).toBe('c')
    expect(s.skipped).toEqual(['b'])
    expect(assignedCount(s)).toBe(1)
  })

  it('戻って別のカテゴリに直せる。先頭では戻れない', () => {
    expect(canBack(s0)).toBe(false)
    expect(back(s0)).toBe(s0)
    const s1 = applied(s0, 'a', 'x')
    expect(canBack(s1)).toBe(true)
    const b = back(s1)
    expect(currentId(b)).toBe('a')
    const fixed = applied(b, 'a', 'y')
    expect(fixed.assigned.a).toBe('y')
    expect(currentId(fixed)).toBe('b')
  })

  it('スキップした項目に戻って分類すると、スキップ扱いから外れる', () => {
    const s = back(skip(s0))
    expect(currentId(s)).toBe('a')
    const t = applied(s, 'a', 'x')
    expect(t.skipped).toEqual([])
    expect(remainingSkipped(t)).toEqual([])
  })

  it('分類済みの項目をスキップし直しても分類は消えない', () => {
    const s = skip(back(applied(s0, 'a', 'x')))
    expect(s.assigned.a).toBe('x')
    expect(s.skipped).toEqual([])
  })

  it('全件で終了。終了後の進捗は total/total、操作しても動かない', () => {
    let s = s0
    for (const id of ['a', 'b', 'c']) s = applied(s, id, 'k')
    expect(isFinished(s)).toBe(true)
    expect(progress(s)).toEqual({ n: 3, total: 3 })
    expect(currentId(s)).toBeNull()
    expect(skip(s)).toBe(s)
    expect(applied(s, 'c', 'z')).toBe(s)
    expect(assignedCount(s)).toBe(3)
  })

  it('途中終了でも付けた分は assigned に残る / 空キューは即終了', () => {
    expect(assignedCount(applied(s0, 'a', 'k'))).toBe(1)
    expect(isFinished(initFlow([]))).toBe(true)
  })
})
