import { describe, expect, it } from 'vitest'
import { ticketChip, parseKot, discoveredCount } from '../src/client/lib/kotTicket'

describe('記録の切符の印', () => {
  it('暫定は「請求待ち」、換算待ちは「換算待ち」、確定済みや不明は出さない', () => {
    expect(ticketChip('provisional')).toEqual({ label: '請求待ち', tone: 'provisional' })
    expect(ticketChip('pending')).toEqual({ label: '換算待ち', tone: 'pending' })
    expect(ticketChip('confirmed')).toBeNull()
    expect(ticketChip('cash')).toBeNull()
    expect(ticketChip(undefined)).toBeNull()
  })
})

describe('登録レスポンスの kot の読み取り', () => {
  const ok = { id: 'x', kot: { effectId: 'dash', fresh: true, firstTime: false } }
  it('正しい形なら取り出す', () => {
    expect(parseKot(ok)).toEqual({ effectId: 'dash', fresh: true, firstTime: false })
  })
  it('欠けている・壊れている・知らない id は null（演出なし）', () => {
    expect(parseKot(null)).toBeNull()
    expect(parseKot('x')).toBeNull()
    expect(parseKot({ id: 'x' })).toBeNull()
    expect(parseKot({ kot: null })).toBeNull()
    expect(parseKot({ kot: { effectId: 'ghost', fresh: true, firstTime: true } })).toBeNull()
    expect(parseKot({ kot: { effectId: 'dash', fresh: 'yes', firstTime: true } })).toBeNull()
    expect(parseKot({ kot: { effectId: 'dash', fresh: true } })).toBeNull()
  })
  it('再送（fresh: false）はそのまま返す。再生するかは呼び出し側が fresh で決める', () => {
    expect(parseKot({ kot: { effectId: 'sit', fresh: false, firstTime: false } })?.fresh).toBe(false)
  })
})

describe('発見数', () => {
  it('知らない id と重複は数えない', () => {
    expect(discoveredCount([{ effectId: 'dash', count: 2 }, { effectId: 'dash', count: 1 }, { effectId: 'ghost', count: 5 }, { effectId: 'sit', count: 1 }])).toBe(2)
    expect(discoveredCount([])).toBe(0)
  })
})
