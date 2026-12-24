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
  propKeyframes,
  propRest,
  restPoses,
  isFront,
  particleKeyframes,
  planFor,
  sKeyframes,
  xKeyframes,
} from '../src/client/lib/kotChoreo'

const WIDTHS = [288, 358, 416]
const NEW_IDS = ['startle', 'munch', 'suitcase', 'snow', 'castle', 'santa', 'legend']
/** 1 演出あたりの粒子の上限（端末への負荷を抑える） */
const MAX_PARTICLES = 48

describe('コットの振り付け', () => {
  it('図鑑のすべての演出と完了の演出に振り付けがある', () => {
    for (const e of KOT_EFFECTS) expect(hasPlan(e.id), e.id).toBe(true)
    expect(hasPlan(CHEER_ID)).toBe(true)
    expect(hasPlan('nope')).toBe(false)
    expect(planFor('nope', { width: 300, size: 80, stub: 84 })).toBeNull()
  })

  it.each(WIDTHS)('どの演出も開始待ち込みで 2.6 秒以内に終わる（切符幅 %ipx）', (width) => {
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

  it('演出の長さはレア度どおり（850 / 1250 / 1650 / 2000 / 2400ms）。最長でも開始待ち込み 2.5 秒', () => {
    for (const e of KOT_EFFECTS) {
      const plan = planFor(e.id, { width: 358, size: 80, stub: 84 })!
      expect(plan.total).toBe(e.ms)
      expect(plan.total + START_DELAY).toBeLessThanOrEqual(2500)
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
    for (const id of ['hello', 'sit', 'leap', 'nap', 'paw', 'flop', 'wake', 'parcel', 'bat', 'pounce', 'tumble', 'skate', 'king', 'giant', 'royal', 'morning', 'night', 'cash', 'startle', 'munch', 'suitcase', 'snow', 'castle', 'santa', 'legend']) {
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

  it('新しい演出は、小物か粒子で表現し、猫のコマだけの平行移動にしない', () => {
    for (const id of NEW_IDS) {
      const plan = planFor(id, { width: 358, size: 80, stub: 84 })!
      const decorated = plan.actors.some((a) => (a.props?.length ?? 0) > 0) || plan.particles.length >= 4
      expect(decorated, id).toBe(true)
      // 傾き・つぶれのキーがある（上下左右だけで動かさない）
      expect(plan.actors.some((a) => a.s.length >= 3), id).toBe(true)
    }
  })

  it('小物は時刻が昇順で、静止ポーズ（動き軽減）に必要な情報がある。粒子の数には上限がある', () => {
    for (const e of KOT_EFFECTS) {
      for (const width of WIDTHS) {
        const plan = planFor(e.id, { width, size: 80, stub: 84 })!
        expect(plan.particles.length, e.id).toBeLessThanOrEqual(MAX_PARTICLES)
        for (const a of plan.actors) {
          for (const pr of a.props ?? []) {
            for (let i = 1; i < pr.keys.length; i++) expect(pr.keys[i].t, `${e.id}/${pr.kind}`).toBeGreaterThanOrEqual(pr.keys[i - 1].t)
            expect(pr.keys[pr.keys.length - 1].t, `${e.id}/${pr.kind}`).toBeLessThanOrEqual(plan.total)
            const kf = propKeyframes(pr.keys, plan.total, pr.kind)
            expect(kf[0].offset).toBe(0)
            expect(kf[kf.length - 1].offset).toBe(1)
            expect(Number.isFinite(propRest(pr.keys).o)).toBe(true)
          }
        }
        // 動き軽減: 静止ポーズが 1 つ以上
        expect(restPoses(plan).length, e.id).toBeGreaterThanOrEqual(1)
      }
    }
  })

  it('動き軽減の静止ポーズでは、サンタ帽・お城・王冠の猫など、その演出らしい小物が見えている', () => {
    const final = (id: string, kind: string) => {
      const plan = planFor(id, { width: 358, size: 80, stub: 84 })!
      const pr = plan.actors.flatMap((a) => a.props ?? []).find((p) => p.kind === kind)!
      return propRest(pr.keys).o
    }
    expect(final('santa', 'santaHat')).toBe(1)
    expect(final('castle', 'castle')).toBe(1)
    expect(final('suitcase', 'suitcase')).toBe(1)
    expect(final('legend', 'aura')).toBeGreaterThan(0)
    // 過ぎ去る小物（びっくり線・かじり終えたおやつ）は静止ポーズには残らない
    expect(final('munch', 'snack')).toBe(0)
    expect(final('startle', 'bang')).toBe(0)
  })

  it('伝説は金の光・星・毛のきらめき（shine）を持ち、最長でも 2.4 秒', () => {
    const plan = planFor('legend', { width: 358, size: 80, stub: 84 })!
    expect(plan.total).toBe(2400)
    const kinds = plan.actors.flatMap((a) => a.props ?? []).map((p) => p.kind)
    expect(kinds).toEqual(expect.arrayContaining(['aura', 'shine']))
    expect(plan.particles.some((p) => p.kind === 'star')).toBe(true)
    expect(plan.particles.some((p) => p.kind === 'rays')).toBe(true)
    const shine = plan.actors[0].props!.find((p) => p.kind === 'shine')!
    expect(propKeyframes(shine.keys, plan.total, 'shine')[1].backgroundPosition).toBeDefined()
  })
})
