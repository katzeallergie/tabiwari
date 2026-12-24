/**
 * 新しい演出の振り付け（びっくり / もぐもぐ / いってきます / 雪あそび / お城 / サンタ / 伝説）。
 * 既存のスプライトに、SVG の小物（kotChoreoKit の PropSpec）と粒子を足して表現する。単純な平行移動だけにしない。
 */
import {
  BACK,
  COLOR,
  EI,
  EIO,
  EO,
  LIN,
  cellPoint,
  confetti,
  dust,
  k,
  mk,
  popS,
  popX,
  popY,
  prop,
  rng,
  stars,
  type Builder,
  type Key,
  type ParticleSpec,
  type PV,
  type SV,
  type YV,
} from './kotChoreoKit'

const RED = '#D8403F'
const GREEN = '#3E9B6B'
const SNOW = '#8EC4DA'

/** 放射状の短い線（びっくり線）。中心から外へ */
function burstLines(cx: number, cy: number, t: number, n: number, r0: number, color: string): ParticleSpec[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + 0.2
    return {
      kind: 'line' as const,
      x: cx + Math.cos(a) * r0,
      y: cy + Math.sin(a) * r0,
      t,
      dur: 320,
      vx: Math.cos(a) * 70,
      vy: Math.sin(a) * 70,
      rot0: (a * 180) / Math.PI,
      size: 12,
      peak: 0.9,
      fadeAt: 0.4,
      color,
      front: true,
    }
  })
}

export const NEW_BUILD: Record<string, Builder> = {
  // びっくり！: のんびり座っているところへ、はっと毛が逆立つ。ぴょんと跳ねて、ぷるぷる震えて、ふーっと戻る
  startle: (b) => {
    const { D, H, sz } = b
    const J = 520
    const shiver: Key<SV>[] = []
    for (let i = 0; i < 6; i++) shiver.push(k(960 + i * 40, { r: i % 2 ? -2.4 : 2.4, sx: 1.03, sy: 1 }, EIO))
    const head = cellPoint(b, 'idle', 0.37, 0.4)
    const fuzz: Key<PV>[] = [k(0, { o: 0, sx: 0.8, sy: 0.8 }), k(J - 10, { o: 0 }, EO), k(J + 30, { o: 1, sx: 0.96, sy: 0.96 }, EO), k(J + 130, { sx: 1.14, sy: 1.14 }, EIO)]
    for (let i = 0; i < 4; i++) fuzz.push(k(J + 190 + i * 70, { sx: i % 2 ? 1.1 : 1.18, sy: i % 2 ? 1.2 : 1.08, r: i % 2 ? 3 : -3 }, EIO))
    fuzz.push(k(J + 490, { o: 1, sx: 1.04, sy: 1.04, r: 0 }, EIO), k(J + 620, { o: 0, sx: 0.92, sy: 0.92 }))
    const y: Key<YV>[] = [
      ...popY(),
      k(J, { y: 0 }, EO),
      k(J + 150, { y: -36 }, LIN),
      k(J + 210, { y: -36 }, EI),
      k(J + 360, { y: 0 }, EO),
      k(J + 440, { y: -5 }, EI),
      k(J + 510, { y: 0 }),
      k(D, { y: 0 }),
    ]
    return {
      actors: [
        mk(
          'idle',
          {
            x: [...popX(H), k(D, { x: H })],
            y,
            s: [
              ...popS(),
              k(J - 30, { sx: 1, sy: 1, r: 0 }, EO),
              k(J + 60, { sx: 0.84, sy: 1.2 }, EO),
              k(J + 210, { sx: 0.9, sy: 1.12 }, EIO),
              k(J + 360, { sx: 1.2, sy: 0.8 }, EO),
              k(J + 420, { sx: 1, sy: 1 }, EIO),
              ...shiver,
              k(1200, { sx: 1, sy: 1, r: 0 }),
              k(D, { sx: 1, sy: 1, r: 0 }),
            ],
            frames: [[0, 0], [330, 2], [380, 0], [J, 1], [1100, 0], [1150, 2], [1200, 0]],
            rest: { x: H, frame: 1 },
            props: [
              prop('fuzz', 0.5, 0.62, 1.08, 1.08, fuzz, { behind: true }),
              prop('bang', 0.37, 0.08, 0.2, 0.33, [k(0, { o: 0 }), k(J + 20, { o: 0, sx: 0.2, sy: 0.2, y: 8 }, BACK), k(J + 60, { o: 1, sx: 0.2, sy: 0.2, y: 8 }, BACK), k(J + 190, { sx: 1.15, sy: 1.15, y: 0, r: -8 }, EIO), k(J + 330, { sx: 1, sy: 1, r: 6 }, EIO), k(J + 520, { r: -4, o: 1 }, EIO), k(J + 650, { o: 0, y: -8, r: 0 })], { ay: 1 }),
            ],
          },
          b,
          1,
        ),
      ],
      particles: [...burstLines(head.x, head.y, J + 20, 6, 30, COLOR.ink), dust(H + sz * 0.22, J + 370, -1, 15), dust(H + sz * 0.78, J + 370, 1, 15)],
    }
  },

  // もぐもぐ: おやつを抱えて、ほおをふくらませてもぐもぐ。かじるたびに小さくなって、ごちそうさま
  munch: (b) => {
    const { D, H, sz } = b
    const bites = [420, 620, 820, 1000]
    const chew: Key<SV>[] = []
    const frames: [number, number][] = [[0, 0], [330, 2], [380, 0]]
    bites.forEach((t, i) => {
      chew.push(k(t, { sx: 1.07, sy: 0.93, r: i % 2 ? 2.5 : -2.5 }, EO), k(t + 90, { sx: 0.97, sy: 1.04 }, EIO), k(t + 170, { sx: 1.04, sy: 0.96, r: i % 2 ? -1.5 : 1.5 }, EIO))
      frames.push([t, 2], [t + 100, 0])
    })
    frames.push([1130, 2])
    const crumbs = (t: number, seed: number): ParticleSpec[] => {
      const r = rng(seed)
      return Array.from({ length: 3 }, () => ({
        kind: 'crumb' as const,
        x: H + sz * 0.38 + (r() - 0.5) * 10,
        y: cellPoint(b, 'idle', 0, 0.8).y,
        t: t + Math.round(r() * 30),
        dur: 420,
        vx: (r() - 0.5) * 80,
        vy: -30 - r() * 40,
        g: 520,
        size: 4 + Math.round(r() * 2),
        color: '#C9964F',
        fadeAt: 0.55,
      }))
    }
    const sc = [1, 0.74, 0.5, 0.26]
    const snack: Key<PV>[] = [k(0, { o: 0, sx: 0.2, sy: 0.2, y: 6, r: -14 }), k(290, { o: 0, sx: 0.2, sy: 0.2, y: 6 }, BACK), k(380, { o: 1, sx: 1, sy: 1, y: 0, r: -14 }, EIO)]
    bites.forEach((t, i) => snack.push(k(t - 40, { r: -14 - i * 3 }, EO), k(t + 40, { sx: sc[i] * 0.86, sy: sc[i] * 0.86, r: -10 - i * 3 }, EIO), k(t + 140, { sx: sc[i] * 0.9, sy: sc[i] * 0.9, r: -14 }, EIO)))
    snack.push(k(1150, { o: 1, sx: 0.12, sy: 0.12 }, EO), k(1190, { o: 0, sx: 0.05, sy: 0.05 }))
    return {
      actors: [
        mk(
          'idle',
          {
            x: [...popX(H), k(D, { x: H })],
            y: [...popY(), k(D, { y: 0 })],
            s: [...popS(), k(370, { sx: 1, sy: 1, r: 0 }, EIO), ...chew, k(1200, { sx: 1, sy: 1.02, r: 0 }, EIO), k(D, { sx: 1, sy: 1, r: 0 })],
            frames,
            rest: { x: H, frame: 2 },
            props: [prop('snack', 0.36, 0.84, 0.3, 0.18, snack)],
          },
          b,
          2,
        ),
      ],
      particles: [...bites.flatMap((t, i) => crumbs(t + 20, 70 + i)), { kind: 'spark', x: H + sz * 0.7, y: cellPoint(b, 'idle', 0, 0.3).y, t: 1100, dur: 380, vy: -12, s0: 0.3, s1: 1, size: 11, color: COLOR.gold, fadeAt: 0.4 }],
    }
  },

  // いってきます: スーツケースに乗って現れ、手を振って、パスポートにぽんとスタンプ
  suitcase: (b) => {
    const { D, H, sz } = b
    const LIFT = 20
    const wave: Key<SV>[] = []
    for (let i = 0; i < 5; i++) wave.push(k(380 + i * 70, { r: i % 2 ? -2 : 2.5, sx: 1, sy: 1 }, EIO))
    const sp = cellPoint(b, 'punch', 0.9, 0.57)
    const stampPt = { x: sp.x, y: sp.y - LIFT + 8 }
    return {
      actors: [
        mk(
          'punch',
          {
            x: [...popX(H), k(760, { x: H }, EO), k(880, { x: H + 6 }, LIN), k(1000, { x: H + 6 }, EIO), k(1120, { x: H }), k(D, { x: H })],
            y: [
              k(0, { y: 8 - LIFT }, EO),
              k(130, { y: -14 - LIFT }, EI),
              k(260, { y: -LIFT }),
              k(1280, { y: -LIFT }, EO),
              k(1350, { y: -LIFT - 9 }, EI),
              k(1420, { y: -LIFT }, EO),
              k(1490, { y: -LIFT - 7 }, EI),
              k(1550, { y: -LIFT }),
              k(D, { y: -LIFT }),
            ],
            s: [
              ...popS(),
              k(380, { sx: 1, sy: 1, r: 0 }, EIO),
              ...wave,
              k(760, { r: 0, sx: 1, sy: 1 }, EO),
              k(830, { sx: 1.1, sy: 0.88, r: -2.5 }, EIO),
              k(890, { sx: 0.94, sy: 1.06, r: 3 }, EIO),
              k(980, { sx: 1.04, sy: 0.96, r: 1.5 }, EIO),
              k(1120, { sx: 1, sy: 1, r: 0 }),
              k(D, { sx: 1, sy: 1, r: 0 }),
            ],
            frames: [[0, 0], [850, 1], [1060, 0]],
            rest: { x: H, frame: 0 },
            props: [
              prop('suitcase', 0.55, 0.887, 0.84, 0.286, [k(0, { o: 1 })], { ay: 0 }),
              prop('passport', 0.9, 0.56, 0.24, 0.31, [
                k(0, { o: 0, y: -10, r: 14 }),
                k(380, { o: 0, y: -12, r: 14 }, EO),
                k(520, { o: 1, y: 0, r: 8 }, EIO),
                k(700, { y: -3, r: 12 }, EIO),
                k(860, { y: 0, r: 10 }, EO),
                k(910, { y: 2, sx: 1.04, sy: 0.94 }, EIO),
                k(1010, { y: -1, sx: 1, sy: 1 }, EIO),
                k(1500, { o: 1, y: -2 }, EIO),
                k(1640, { o: 0, y: -14 }),
              ]),
              prop('stamp', 0.9, 0.57, 0.22, 0.22, [k(0, { o: 0, sx: 2, sy: 2, r: -30 }), k(880, { o: 0, sx: 2, sy: 2, r: -30 }, EO), k(920, { o: 0.9, sx: 1, sy: 1, r: -14 }, EO), k(1500, { o: 0.9 }), k(1640, { o: 0, y: -14 })]),
            ],
          },
          b,
          0,
        ),
      ],
      particles: [
        { kind: 'ring', x: stampPt.x, y: stampPt.y - 8, t: 890, dur: 420, s0: 0.3, s1: 1.6, size: 26, color: '#E0453B', peak: 0.8, fadeAt: 0.3 },
        ...stars(stampPt.x, stampPt.y - 8, 900, 5, 62, ['#E0453B', COLOR.ticket, COLOR.white], 81),
        dust(H + sz * 0.2, 260, -1),
        dust(H + sz * 0.85, 260, 1),
      ],
    }
  },

  // 雪あそび: 雪が降り積もって、頭にも雪。ぷるぷる振るって、前足でぺしぺし払う
  snow: (b) => {
    const { D, H, sz } = b
    const r = rng(7)
    const fall: ParticleSpec[] = []
    for (let i = 0; i < 14; i++) {
      fall.push({
        kind: i % 3 === 0 ? 'flake' : 'snow',
        x: H - 14 + r() * (sz + 28),
        y: -sz - 34 - r() * 16,
        t: i * 58,
        dur: 1000 + Math.round(r() * 100),
        vx: (r() - 0.5) * 28,
        vy: 78 + r() * 28,
        rot: (r() - 0.5) * 200,
        s0: 1,
        s1: 1,
        size: i % 3 === 0 ? 11 : 4 + Math.round(r() * 3),
        color: SNOW,
        peak: 0.95,
        fadeAt: 0.82,
        front: true,
      })
    }
    const paw = cellPoint(b, 'punch', 0.84, 0.52)
    const puffAt = (t: number, x: number, y: number, n: number, seed: number): ParticleSpec[] => {
      const q = rng(seed)
      return Array.from({ length: n }, () => ({
        kind: 'puff' as const,
        x,
        y,
        t: t + Math.round(q() * 40),
        dur: 460,
        vx: 20 + q() * 90,
        vy: -30 - q() * 50,
        g: 200,
        s0: 0.5,
        s1: 1.3,
        size: 6 + Math.round(q() * 4),
        peak: 0.95,
        fadeAt: 0.4,
        front: true,
      }))
    }
    const headPt = cellPoint(b, 'punch', 0.58, 0.18)
    const shake: Key<SV>[] = []
    for (let i = 0; i < 6; i++) shake.push(k(1000 + i * 45, { r: i % 2 ? -7 : 7, sx: 1, sy: 1 }, EIO))
    return {
      actors: [
        mk(
          'punch',
          {
            x: [...popX(H), k(D, { x: H })],
            y: [...popY(), k(D, { y: 0 })],
            s: [
              ...popS(),
              k(380, { r: 0, sx: 1, sy: 1 }, EIO),
              k(520, { r: -1.5, sx: 1.01, sy: 0.99 }, EIO),
              k(660, { r: 1.5 }, EIO),
              k(800, { r: -1.5 }, EIO),
              k(950, { r: 0 }, EIO),
              ...shake,
              k(1290, { r: 0, sx: 1.06, sy: 0.94 }, EO),
              k(1340, { sx: 1, sy: 1, r: 0 }, EIO),
              k(1430, { r: 3, sx: 1.08, sy: 0.92 }, EO),
              k(1520, { r: 0, sx: 1, sy: 1 }, EIO),
              k(D, { sx: 1, sy: 1, r: 0 }),
            ],
            frames: [[0, 0], [1180, 1], [1260, 0], [1360, 1], [1450, 0]],
            rest: { x: H, frame: 0 },
            props: [
              prop('snowCap', 0.58, 0.24, 0.3, 0.16, [k(0, { o: 0, sx: 0.3, sy: 0.3 }), k(560, { o: 0, sx: 0.3, sy: 0.3 }, EO), k(900, { o: 1, sx: 1, sy: 1 }, EIO), k(1000, { r: 0, y: 0 }, EIO), k(1100, { r: 14, x: 6, y: -2 }, EIO), k(1180, { r: 30, x: 14, y: 6, o: 0.9 }, EI), k(1230, { r: 40, x: 20, y: 22, o: 0 })], { ay: 1 }),
              prop('mound', 0.5, 0.97, 0.9, 0.28, [k(0, { o: 0, sy: 0.1 }), k(250, { o: 1, sy: 0.1 }, EO), k(980, { sy: 1, sx: 1 }, EIO), k(1190, { sy: 0.8, sx: 1.04 }, EO), k(1500, { sy: 0.6, sx: 1.02 }, EIO)], { ay: 1 }),
            ],
          },
          b,
          0,
        ),
      ],
      particles: [...fall, ...puffAt(1190, headPt.x + 4, headPt.y + 4, 4, 91), ...puffAt(1190, paw.x, paw.y, 5, 92), ...puffAt(1370, paw.x, paw.y, 5, 93), dust(H + sz * 0.2, 260, -1)],
    }
  },

  // お城のコット: 半券の窓に夕焼けとお城のシルエットが昇り、背にして誇らしげに胸を張る
  castle: (b) => {
    const { D, stub, sz } = b
    const sx0 = (stub - sz) / 2
    const base = 0.72
    const sp = (t: number, fx: number, fy: number, size: number, c: string = COLOR.gold): ParticleSpec => ({
      kind: 'spark',
      x: b.w - stub + fx * stub,
      y: fy,
      t,
      dur: 520,
      vy: -8,
      s0: 0.3,
      s1: 1,
      size,
      color: c,
      fadeAt: 0.4,
      front: true,
    })
    return {
      actors: [
        mk(
          'idle',
          {
            layer: 'stub',
            x: [k(0, { x: sx0, o: 0 }), k(400, { x: sx0, o: 0 }), k(440, { x: sx0, o: 1 })],
            y: [k(0, { y: 30 }, EO), k(380, { y: 30 }, EO), k(620, { y: -4 }, EIO), k(700, { y: 0 }), k(1250, { y: 0 }, EIO), k(1350, { y: -1.5 }, EIO), k(1500, { y: 0 }), k(D, { y: 0 })],
            s: [
              k(0, { sx: base, sy: base, r: 0 }, EIO),
              k(700, { sx: base, sy: base }, EO),
              k(780, { sx: base * 1.06, sy: base * 0.94 }, EIO),
              k(900, { sx: base * 0.98, sy: base * 1.02 }, EIO),
              k(1150, { sx: base * 0.97, sy: base * 1.07 }, EIO),
              k(1500, { sx: base, sy: base * 1.07 }, EIO),
              k(1750, { sx: base, sy: base }),
              k(D, { sx: base, sy: base }),
            ],
            frames: [[0, 0], [380, 0], [900, 2], [1500, 0], [1640, 2], [1760, 0]],
            rest: { x: sx0, frame: 2, sx: base, sy: base },
            props: [
              prop('sunset', 0.5, 0.58, 1.7, 1.7, [k(0, { o: 0, sx: 0.5, sy: 0.5 }), k(500, { o: 1, sx: 1, sy: 1 }, EO), k(1500, { sx: 1.08, sy: 1.08 }, EIO), k(D, { sx: 1.04, sy: 1.04 })], { behind: true }),
              prop('castle', 0.5, 1.0, 1.5, 1.38, [k(0, { o: 0, y: 40 }), k(60, { o: 1, y: 40 }, EO), k(620, { y: -3 }, EIO), k(740, { y: 0 })], { behind: true, ay: 1 }),
            ],
          },
          b,
          2,
        ),
      ],
      particles: [sp(800, 0.2, 18, 11), sp(1000, 0.8, 30, 12), sp(1220, 0.5, 10, 13, COLOR.white), sp(1500, 0.15, 40, 10), sp(1620, 0.85, 20, 11), sp(1700, 0.5, 26, 12)],
    }
  },

  // サンタコット: 帽子がぽとんと降ってきて、うなずくたびに揺れる。プレゼントがぽん。クリスマス期間限定
  santa: (b) => {
    const { D, H, sz } = b
    const nod: Key<SV>[] = []
    for (let i = 0; i < 4; i++) nod.push(k(760 + i * 120, { r: i % 2 ? 4 : -5, sx: 1, sy: 1 }, EIO))
    const gift = cellPoint(b, 'idle', 0.86, 0.9)
    const hat: Key<PV>[] = [
      k(0, { o: 0, y: -46, r: 40 }),
      k(380, { o: 0, y: -46, r: 40 }, EI),
      k(430, { o: 1, y: -30, r: 25 }, EI),
      k(540, { o: 1, y: 2, r: -6, sx: 1.08, sy: 0.82 }, EO),
      k(630, { y: -2, r: 5, sx: 0.97, sy: 1.04 }, EIO),
      k(730, { y: 0, r: -4, sx: 1, sy: 1 }, EIO),
      k(850, { r: 6 }, EIO),
      k(970, { r: -6 }, EIO),
      k(1090, { r: 5 }, EIO),
      k(1210, { r: -3 }, EIO),
      k(1330, { r: 0 }, EIO),
    ]
    return {
      actors: [
        mk(
          'idle',
          {
            x: [...popX(H), k(D, { x: H })],
            y: [...popY(), k(1290, { y: 0 }, EO), k(1380, { y: -11 }, EI), k(1470, { y: 0 }, EO), k(1560, { y: -8 }, EI), k(1640, { y: 0 }), k(D, { y: 0 })],
            s: [
              ...popS(),
              k(380, { sx: 1, sy: 1, r: 0 }, EIO),
              k(540, { sx: 1.04, sy: 0.93 }, EO),
              k(650, { sx: 1, sy: 1 }, EIO),
              ...nod,
              k(1280, { r: 0, sx: 1.1, sy: 0.88 }, EO),
              k(1380, { sx: 0.94, sy: 1.1 }, EIO),
              k(1470, { sx: 1.14, sy: 0.84 }, EO),
              k(1560, { sx: 0.96, sy: 1.08 }, EIO),
              k(1640, { sx: 1.1, sy: 0.88 }, EO),
              k(1760, { sx: 1, sy: 1 }),
              k(D, { sx: 1, sy: 1 }),
            ],
            frames: [[0, 0], [330, 2], [380, 0], [1000, 2]],
            rest: { x: H, frame: 2 },
            props: [
              prop('santaHat', 0.36, 0.38, 0.38, 0.33, hat, { ax: 0.5, ay: 0.95 }),
              prop('gift', 0.86, 0.9, 0.24, 0.23, [k(0, { o: 0, sx: 0.2, sy: 0.2, y: 8 }), k(840, { o: 0, sx: 0.2, sy: 0.2, y: 8 }, BACK), k(980, { o: 1, sx: 1.1, sy: 1.1, y: -4 }, EIO), k(1080, { sx: 1, sy: 1, y: 0 })], { ay: 1 }),
            ],
          },
          b,
          2,
        ),
      ],
      particles: [
        ...confetti(gift.x, gift.y - 10, 960, 16, [RED, GREEN, COLOR.white, COLOR.gold], 61, 1.1),
        ...stars(gift.x, gift.y - 10, 960, 4, 50, [COLOR.gold, COLOR.white], 62),
        { kind: 'spark', x: H + sz * 0.5, y: cellPoint(b, 'idle', 0, 0.2).y, t: 1500, dur: 520, vy: -10, s0: 0.3, s1: 1, size: 12, color: COLOR.gold, fadeAt: 0.4 },
        { kind: 'spark', x: H + sz * 0.15, y: cellPoint(b, 'idle', 0, 0.3).y, t: 1700, dur: 520, vy: -10, s0: 0.3, s1: 1, size: 10, color: COLOR.gold, fadeAt: 0.4 },
        dust(H + sz * 0.2, 260, -1),
        dust(H + sz * 0.8, 260, 1),
      ],
    }
  },

  // 伝説のコット: 光の輪が広がり、金色の光をまとって浮かび、毛がきらめいて、静かに降り立つ
  legend: (b) => {
    const { D, H, sz } = b
    const c0 = cellPoint(b, 'crown', 0.5, 0.5)
    const c = { x: c0.x, y: c0.y - 24 }
    const spiral: ParticleSpec[] = []
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2
      spiral.push({
        kind: 'star',
        x: c.x + Math.cos(a) * 14,
        y: c.y + Math.sin(a) * 10,
        t: 520 + i * 55,
        dur: 900,
        vx: Math.cos(a) * 60,
        vy: Math.sin(a) * 46 - 10,
        rot: 140,
        s0: 0.3,
        s1: 1,
        size: i % 2 ? 9 : 13,
        color: i % 3 === 0 ? COLOR.white : COLOR.gold,
        fadeAt: 0.5,
        front: true,
      })
    }
    const aura: Key<PV>[] = [k(0, { o: 0, sx: 1, sy: 1 }), k(300, { o: 0 }, EO), k(800, { o: 0.9, sx: 1.12, sy: 1.12 }, EIO), k(1200, { o: 0.55, sx: 1.06, sy: 1.06 }, EIO), k(1700, { o: 0.95, sx: 1.14, sy: 1.14 }, EIO), k(D, { o: 0.4, sx: 1.05, sy: 1.05 })]
    return {
      actors: [
        mk(
          'crown',
          {
            x: [k(0, { x: H, o: 0 }, LIN), k(420, { x: H, o: 1 })],
            y: [k(0, { y: -8 }, EO), k(700, { y: -30 }, EIO), k(1000, { y: -26 }, EIO), k(1300, { y: -32 }, EIO), k(1650, { y: -28 }, EI), k(1800, { y: 0 }, EO), k(1880, { y: -6 }, EI), k(1950, { y: 0 }), k(D, { y: 0 })],
            s: [
              k(0, { sx: 0.6, sy: 0.6, r: 0 }, EO),
              k(520, { sx: 1.06, sy: 1.06, r: 0 }, EIO),
              k(700, { sx: 1, sy: 1, r: -3 }, EIO),
              k(1000, { r: 3 }, EIO),
              k(1300, { r: -2 }, EIO),
              k(1650, { sx: 1.02, sy: 0.98, r: 0 }, EIO),
              k(1800, { sx: 1.18, sy: 0.82 }, EO),
              k(1900, { sx: 0.97, sy: 1.05 }, EIO),
              k(2000, { sx: 1.03, sy: 0.97 }, EIO),
              k(2100, { sx: 1, sy: 1 }),
              k(D, { sx: 1, sy: 1 }),
            ],
            frames: [[0, 1]],
            rest: { x: H, frame: 1 },
            props: [
              prop('aura', 0.5, 0.5, 1, 1, aura, { behind: true, frame: 1 }),
              prop('shine', 0.5, 0.5, 1, 1, [k(0, { o: 0, p: 100 }), k(1000, { o: 0, p: 100 }), k(1020, { o: 1, p: 100 }, LIN), k(1500, { o: 1, p: 0 }, LIN), k(1520, { o: 0, p: 0 }), k(1700, { o: 0, p: 100 }), k(1720, { o: 1, p: 100 }, LIN), k(2200, { o: 1, p: 0 }), k(2220, { o: 0 })], { frame: 1 }),
            ],
          },
          b,
          1,
        ),
      ],
      particles: [
        { kind: 'rays', x: c.x, y: c.y, t: 0, dur: 2300, rot0: 0, rot: 70, s0: 0.5, s1: 1.25, size: 150, color: '#FFE28A', peak: 0.55, fadeAt: 0.7 },
        { kind: 'glow', x: c.x, y: c.y, t: 0, dur: 900, s0: 0.4, s1: 1.4, size: 120, color: COLOR.gold, peak: 0.8, fadeAt: 0.5 },
        { kind: 'ring', x: c.x, y: c.y, t: 380, dur: 700, s0: 0.3, s1: 3.2, size: 44, color: COLOR.goldLight, peak: 0.9, fadeAt: 0.3 },
        { kind: 'glow', x: c.x, y: c.y, t: 1650, dur: 700, s0: 0.5, s1: 1.8, size: 120, color: COLOR.goldLight, peak: 0.85, fadeAt: 0.4 },
        { kind: 'ring', x: H + sz * 0.5, y: -4, t: 1800, dur: 560, s0: 0.3, s1: 3.4, size: 30, color: COLOR.gold, peak: 0.8, fadeAt: 0.3 },
        ...spiral,
        ...confetti(c.x, c.y, 1620, 16, [COLOR.gold, COLOR.goldLight, COLOR.white, COLOR.ticket], 99, 1.3),
        dust(H + sz * 0.2, 1800, -1, 16),
        dust(H + sz * 0.8, 1800, 1, 16),
      ],
    }
  },
}
