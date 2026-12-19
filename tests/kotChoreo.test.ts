import { describe, expect, it } from 'vitest'
import { KOT_EFFECTS, SPRITE_FRAMES } from '@shared/kot'
import {
  CHEER_ID,
  MAX_TOTAL,
  PARTICLE_TAIL,
  START_DELAY,
  endTimes,
  frameKeyframes,
  hasPlan,
  isFront,
  particleKeyframes,
  planFor,
  sKeyframes,
  xKeyframes,
} from '../src/client/lib/kotChoreo'

const WIDTHS = [288, 358, 416]

describe('コットの振り付け', () => {
  it('24 種すべてと完了の演出に振り付けがある', () => {
    for (const e of KOT_EFFECTS) expect(hasPlan(e.id), e.id).toBe(true)
    expect(hasPlan(CHEER_ID)).toBe(true)
    expect(hasPlan('nope')).toBe(false)
    expect(planFor('nope', { width: 300, size: 80, stub: 84 })).toBeNull()
  })

  it.each(WIDTHS)('どの演出も開始待ち込みで 2 秒以内に終わる（切符幅 %ipx）', (width) => {
    const bad: string[] = []
    for (const id of [...KOT_EFFECTS.map((e) => e.id), CHEER_ID]) {
      const plan = planFor(id, { width, size: 80, stub: 84 })!
      const end = endTimes(plan)
      if (plan.total + START_DELAY > MAX_TOTAL) bad.push(`${id}: total ${plan.total}`)
      // 猫の動きは演出の長さの中、粒子の余韻は少しだけはみ出してよい
      if (end.actors > plan.total) bad.push(`${id}: actors end ${end.actors} > ${plan.total}`)
      if (end.particles > plan.total + PARTICLE_TAIL) bad.push(`${id}: particles end ${end.particles} > ${plan.total + PARTICLE_TAIL}`)
      if (end.particles + START_DELAY > MAX_TOTAL) bad.push(`${id}: particles+delay ${end.particles + START_DELAY}`)
    }
    expect(bad).toEqual([])
  })

  it('演出の長さは通常 850 / レア 1250 / 特別 1650ms', () => {
    for (const e of KOT_EFFECTS) {
      expect(planFor(e.id, { width: 358, size: 80, stub: 84 })!.total).toBe(e.ms)
    }
  })

  it('コマ番号はスプライトのコマ数の範囲に収まり、先頭は 0ms から', () => {
    for (const id of [...KOT_EFFECTS.map((e) => e.id), CHEER_ID]) {
      const plan = planFor(id, { width: 358, size: 80, stub: 84 })!
      for (const a of plan.actors) {
        expect(a.frames[0][0], id).toBe(0)
        for (const [, f] of a.frames) {
          expect(f, id).toBeGreaterThanOrEqual(0)
          expect(f, id).toBeLessThan(SPRITE_FRAMES[a.sprite])
        }
        if (a.rest) expect(a.rest.frame, id).toBeLessThan(SPRITE_FRAMES[a.sprite])
      }
    }
  })

  it('各 key の時刻は昇順で、静止ポーズが必ずある（行進は先頭の 1 匹だけ）', () => {
    for (const id of [...KOT_EFFECTS.map((e) => e.id), CHEER_ID]) {
      const plan = planFor(id, { width: 358, size: 80, stub: 84 })!
      for (const a of plan.actors) {
        for (const keys of [a.x, a.y, a.s]) {
          for (let i = 1; i < keys.length; i++) expect(keys[i].t, id).toBeGreaterThanOrEqual(keys[i - 1].t)
        }
      }
      expect(plan.actors.filter((a) => a.rest).length, id).toBeGreaterThanOrEqual(1)
    }
    expect(planFor('parade', { width: 358, size: 80, stub: 84 })!.actors).toHaveLength(3)
  })

  it('逃げる（画面の外へ出る）のは、レシート泥棒と、走り抜ける・カードで出発の系統だけ。明細チェックは居残る', () => {
    const w = 358
    const leaves = (id: string) => {
      const plan = planFor(id, { width: w, size: 80, stub: 84 })!
      return plan.actors.some((a) => (a.x.at(-1)?.v.x ?? 0) > w)
    }
    expect(leaves('thief')).toBe(true)
    expect(leaves('read')).toBe(false)
    for (const id of ['hello', 'sit', 'leap', 'nap', 'paw', 'flop', 'wake', 'parcel', 'bat', 'pounce', 'tumble', 'skate', 'king', 'giant', 'royal', 'morning', 'night', 'cash']) {
      expect(leaves(id), id).toBe(false)
    }
  })

  it('どアップは半券の窓の中、拡大 1.6 倍で動く', () => {
    const plan = planFor('giant', { width: 358, size: 80, stub: 84 })!
    expect(plan.actors[0].layer).toBe('stub')
    expect(plan.actors[0].s[0].v.sx).toBe(1.6)
  })

  it('キーフレームは offset が 0〜1 で、先頭と末尾が補われる', () => {
    const kf = xKeyframes([{ t: 100, v: { x: 10, o: 0 } }, { t: 300, v: { x: 20, o: 1 } }], 500, 0)
    expect(kf[0].offset).toBe(0)
    expect(kf[kf.length - 1].offset).toBe(1)
    const s = sKeyframes([{ t: 0, v: { sx: 1.2 } }, { t: 200, v: { sy: 0.8 } }], 400)
    // 書かれていない値は直前の値を引き継ぐ
    expect(String(s[1].transform)).toContain('scale(1.2,0.8)')
    const f = frameKeyframes('idle', [[0, 0], [100, 2]], 400)
    expect(parseFloat(String(f[1].backgroundPosition))).toBeCloseTo(66.667, 2)
    expect(f[0].easing).toBe('steps(1,end)')
  })

  it('粒子のキーフレームは重力で落ち、最後は消える', () => {
    const kf = particleKeyframes({ kind: 'confetti', x: 100, y: -20, t: 0, dur: 800, vy: -200, g: 600, size: 8 })
    expect(kf[0].opacity).toBe(0)
    expect(kf[kf.length - 1].opacity).toBe(0)
    expect(isFront({ kind: 'dust', x: 0, y: 0, t: 0, dur: 1 })).toBe(false)
    expect(isFront({ kind: 'spark', x: 0, y: 0, t: 0, dur: 1 })).toBe(true)
  })
})
