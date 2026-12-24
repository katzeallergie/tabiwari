import { describe, expect, it } from 'vitest'
import { firstAreaLabel, formatFirstSeen, newEffectIds, ticketMilestones, unlockPercent, withSeen } from '../src/client/lib/kotInfo'

describe('初めて会った日時（旅の現地時間）', () => {
  it('Europe/Berlin で表示する（UTC 17:05 は冬時間で 18:05）', () => {
    expect(formatFirstSeen('2026-12-24T17:05:00.000Z', 'Europe/Berlin')).toBe('12月24日 18:05')
  })
  it('日付をまたぐときも現地の日付になる', () => {
    expect(formatFirstSeen('2026-12-24T23:30:00Z', 'Europe/Berlin')).toBe('12月25日 00:30')
  })
  it('壊れた日時は null、不正なタイムゾーンでも落ちない', () => {
    expect(formatFirstSeen('xx', 'Europe/Berlin')).toBeNull()
    expect(formatFirstSeen('2026-12-24T17:05:00Z', 'Nowhere/Land')).toMatch(/^\d+月\d+日 \d\d:\d\d$/)
  })
})

describe('都市ラベル・解放率・NEW', () => {
  it('国旗＋名前。名前が無ければ null', () => {
    expect(firstAreaLabel({ firstAreaName: 'プラハ', firstAreaFlag: '🇨🇿' })).toBe('🇨🇿 プラハ')
    expect(firstAreaLabel({ firstAreaName: 'プラハ', firstAreaFlag: null })).toBe('プラハ')
    expect(firstAreaLabel({ firstAreaName: null, firstAreaFlag: '🇨🇿' })).toBeNull()
  })
  it('解放率は切り捨ての整数', () => {
    expect(unlockPercent(0, 30)).toBe(0)
    expect(unlockPercent(10, 30)).toBe(33)
    expect(unlockPercent(30, 30)).toBe(100)
    expect(unlockPercent(1, 0)).toBe(0)
  })
  it('firstSeen のものだけ NEW。既読にすると落ちる', () => {
    const f = [
      { effectId: 'a', firstSeen: true },
      { effectId: 'b', firstSeen: false },
    ]
    expect(newEffectIds(f)).toEqual(['a'])
    expect(newEffectIds(withSeen(f, ['a']))).toEqual([])
    expect(f[0].firstSeen).toBe(true)
  })
})

describe('切符に出すマイルストーン', () => {
  it('最大 2 件。残りは通知履歴へ', () => {
    const m = [
      { key: 'first_expense', text: 'A' },
      { key: 'count:10', text: 'B' },
      { key: 'kot:25', text: 'C' },
    ]
    expect(ticketMilestones({ milestones: m })).toEqual(['A', 'B'])
  })
  it('精算完了・知らないキー・壊れた要素・空文言は出さない（既存の完了演出を優先）', () => {
    expect(
      ticketMilestones({ milestones: [{ key: 'settlement_complete', text: 'x' }, { key: 'zzz', text: 'y' }, null, { key: 'count:10', text: '  ' }, { key: 'count:25', text: 'ok' }] }),
    ).toEqual(['ok'])
  })
  it('無い・壊れているときは空', () => {
    expect(ticketMilestones(null)).toEqual([])
    expect(ticketMilestones({})).toEqual([])
    expect(ticketMilestones({ milestones: 'x' })).toEqual([])
  })
})
