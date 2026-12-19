import { describe, expect, it } from 'vitest'
import { dateRange, formatReceiptRange, nextFocusTarget, usesRun, walkDurationMs } from '../src/client/lib/journeyUi'

describe('nextFocusTarget', () => {
  it('次の欄、なければ前の欄の先頭、他になければ null', () => {
    expect(nextFocusTarget(['a', 'b', 'c'], 'a')).toBe('b')
    expect(nextFocusTarget(['a', 'b', 'c'], 'b')).toBe('c')
    expect(nextFocusTarget(['a', 'b', 'c'], 'c')).toBe('a')
    expect(nextFocusTarget(['a'], 'a')).toBeNull()
    expect(nextFocusTarget([], 'a')).toBeNull()
    expect(nextFocusTarget(['a', 'b'], 'x')).toBe('a')
  })
})

describe('walk', () => {
  it('移動時間は下限と上限に収まる', () => {
    expect(walkDurationMs(0, 0.1)).toBe(640)
    expect(walkDurationMs(0, 1)).toBe(1600)
    expect(walkDurationMs(1, 0.5)).toBe(1100)
  })
  it('半分より長ければ走る', () => {
    expect(usesRun(0, 0.5)).toBe(false)
    expect(usesRun(0, 0.51)).toBe(true)
  })
})

describe('receipt date range', () => {
  it('最小と最大', () => {
    expect(dateRange([])).toBeNull()
    expect(dateRange(['2026-06-03', '2026-06-01', '2026-06-09'])).toEqual({ from: '2026-06-01', to: '2026-06-09' })
  })
  it('書式', () => {
    expect(formatReceiptRange({ from: '2026-06-01', to: '2026-06-01' })).toBe('2026.06.01')
    expect(formatReceiptRange({ from: '2026-06-01', to: '2026-06-09' })).toBe('2026.06.01 – 06.09')
    expect(formatReceiptRange({ from: '2026-12-30', to: '2027-01-02' })).toBe('2026.12.30 – 2027.01.02')
  })
})
