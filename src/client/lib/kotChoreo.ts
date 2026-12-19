/**
 * コットの演出の振り付け（純粋なデータ）。DOM にも React にも触れず、描画側（KotStage）が WAAPI に変換する。
 *
 * 座標系（stage 座標）: 原点は切符の左上。x は猫のコマ（正方形）の左端、y は 0 が「切符の上辺に立つ位置」で、負が上。
 * 猫は 3 層（x・y・s）に分けて動かす。x=横移動と不透明度、y=縦移動、s=つぶれ・回転。層ごとにイージングを変えられるので、
 * 放物線（横は等速・縦は減速→加速）やスカッシュ＆ストレッチが素直に書ける。
 */
import { SPRITE_FRAMES, kotById, type KotSprite } from '@shared/kot'

/** WAAPI の Keyframe（DOM の型に依存しないよう、ここで定義する） */
type Keyframe = { offset?: number; easing?: string; [property: string]: string | number | null | undefined }

/** n コマ横並びのスプライトの background-position。KotSprite.tsx の framePosition と同じ式 */
function framePosition(sprite: KotSprite, frame: number): string {
  const n = SPRITE_FRAMES[sprite]
  const f = Math.max(0, Math.min(n - 1, Math.round(frame)))
  return n > 1 ? `${(f / (n - 1)) * 100}% 0` : '0 0'
}

export const STAGE_SIZE = 80
export const STUB_W = 84
/** 切符が出きってから演出を始めるまでの間 */
export const START_DELAY = 100
/** 演出全体（開始待ち込み）の上限 */
export const MAX_TOTAL = 2000
/** 粒子が演出本体より後ろに伸びてよい量 */
export const PARTICLE_TAIL = 250
/** 各スプライトで、絵のいちばん下の行（256px のコット内）。足が切符の縁にぴったり乗るよう、余白ぶん下げるのに使う */
const SPRITE_BOTTOM: Record<KotSprite, number> = {
  run: 241, walk: 235, idle: 252, peek: 252, jump: 252, sleep: 251, box: 243,
  receipt: 244, punch: 222, belly: 223, crown: 203, coin: 212, surf: 213, stretch: 201,
}
/** コマの下端から絵の足元までの余白（px）。コマをこの分だけ下げると、足が y=0（切符の縁）に乗る */
export function feetOf(sprite: KotSprite, size: number): number {
  return Math.max(0, ((256 - SPRITE_BOTTOM[sprite]) / 256) * size - 1)
}
/** 切符の縁から上へ、猫を「縁の後ろ」で切り抜く領域の高さ */
export const RISE_PAD = 34

export interface Ctx {
  /** 切符の幅 */
  width: number
  size: number
  stub: number
}

export interface Key<V> {
  t: number
  v: V
  /** この key から次の key までのイージング */
  e?: string
}
export interface XV {
  x?: number
  o?: number
}
export interface YV {
  y?: number
}
export interface SV {
  sx?: number
  sy?: number
  r?: number
}

export type Layer = 'air' | 'rise' | 'stub'

export interface Rest {
  x: number
  frame: number
  sx?: number
  sy?: number
}

export interface ActorSpec {
  sprite: KotSprite
  layer: Layer
  x: Key<XV>[]
  y: Key<YV>[]
  s: Key<SV>[]
  /** [開始 ms, コマ番号]。最初は 0ms */
  frames: [number, number][]
  origin: string
  /** 動き軽減のときの静止ポーズ。null なら出さない（行進の 2 匹目以降） */
  rest: Rest | null
}

export type ParticleKind = 'dust' | 'paw' | 'paper' | 'spark' | 'z' | 'drop' | 'confetti' | 'line' | 'moon' | 'glow'

export interface ParticleSpec {
  kind: ParticleKind
  /** 中心の位置（stage 座標） */
  x: number
  y: number
  t: number
  dur: number
  /** 速度 px/s と重力 px/s² */
  vx?: number
  vy?: number
  g?: number
  /** 回転の総量（度） */
  rot?: number
  s0?: number
  s1?: number
  size?: number
  color?: string
  /** 最大の不透明度 */
  peak?: number
  /** 0〜1。この割合を過ぎたら消えていく */
  fadeAt?: number
  /** 猫より手前に描く（既定: 土煙・光・スピード線は奥、それ以外は手前） */
  front?: boolean
}

export interface Plan {
  id: string
  /** 演出の長さ（ms。開始待ちは含まない） */
  total: number
  sprite: KotSprite
  actors: ActorSpec[]
  particles: ParticleSpec[]
}

// ---------- イージング ----------
const LIN = 'linear'
const EO = 'cubic-bezier(.2,.75,.3,1)'
const EI = 'cubic-bezier(.55,0,.9,.55)'
const EIO = 'cubic-bezier(.45,0,.25,1)'
const BACK = 'cubic-bezier(.34,1.56,.64,1)'
const RUSH = 'cubic-bezier(.6,0,.9,.5)'

const k = <V>(t: number, v: V, e?: string): Key<V> => ({ t, v, e })

// ---------- キーフレーム変換 ----------
function carry<V extends object>(keys: readonly Key<V>[], init: Required<V>): Key<Required<V>>[] {
  let cur: Required<V> = { ...init }
  return keys.map((key) => {
    cur = { ...cur, ...key.v }
    return { t: key.t, e: key.e, v: { ...cur } }
  })
}

function pad<V>(keys: Key<V>[], total: number): Key<V>[] {
  if (keys.length === 0) return keys
  const out = [...keys]
  if (out[0].t > 0) out.unshift({ t: 0, v: out[0].v })
  const last = out[out.length - 1]
  if (last.t < total) out.push({ t: total, v: last.v })
  return out
}

function toFrames<V>(keys: Key<V>[], total: number, make: (v: V) => Keyframe): Keyframe[] {
  const p = pad(keys, total)
  return p.map((key, i) => ({
    ...make(key.v),
    offset: Math.min(1, Math.max(0, key.t / total)),
    ...(key.e && i < p.length - 1 ? { easing: key.e } : {}),
  }))
}

export function xKeyframes(keys: readonly Key<XV>[], total: number, homeX: number): Keyframe[] {
  return toFrames(carry(keys, { x: homeX, o: 1 }), total, (v) => ({ transform: `translate3d(${r2(v.x)}px,0,0)`, opacity: v.o }))
}
export function yKeyframes(keys: readonly Key<YV>[], total: number): Keyframe[] {
  return toFrames(carry(keys, { y: 0 }), total, (v) => ({ transform: `translate3d(0,${r2(v.y)}px,0)` }))
}
export function sKeyframes(keys: readonly Key<SV>[], total: number): Keyframe[] {
  return toFrames(carry(keys, { sx: 1, sy: 1, r: 0 }), total, (v) => ({
    transform: `rotate(${r2(v.r)}deg) scale(${r2(v.sx)},${r2(v.sy)})`,
  }))
}

/** コマの切り替え。各区間は step-end で、指定時刻ちょうどに次のコマへ飛ぶ */
export function frameKeyframes(sprite: KotSprite, frames: readonly [number, number][], total: number): Keyframe[] {
  const sorted = [...frames].sort((a, b) => a[0] - b[0])
  const keys: Key<number>[] = sorted.map(([t, f]) => ({ t, v: f, e: 'steps(1,end)' }))
  return toFrames(keys, total, (f) => ({ backgroundPosition: framePosition(sprite, f) }))
}

export function particleKeyframes(p: ParticleSpec): Keyframe[] {
  const size = p.size ?? 12
  const peak = p.peak ?? 1
  const fadeAt = p.fadeAt ?? 0.55
  const g = p.g ?? 0
  const n = 10
  const out: Keyframe[] = []
  for (let i = 0; i <= n; i++) {
    const u = i / n
    const sec = (u * p.dur) / 1000
    const px = p.x + (p.vx ?? 0) * sec
    const py = p.y + (p.vy ?? 0) * sec + 0.5 * g * sec * sec
    const sc = (p.s0 ?? 1) + ((p.s1 ?? 1) - (p.s0 ?? 1)) * (1 - (1 - u) * (1 - u))
    const o = u < 0.12 ? (u / 0.12) * peak : u > fadeAt ? peak * Math.max(0, 1 - (u - fadeAt) / (1 - fadeAt)) : peak
    out.push({
      offset: u,
      transform: `translate3d(${r2(px - size / 2)}px,${r2(py - size / 2)}px,0) rotate(${r2((p.rot ?? 0) * u)}deg) scale(${r2(sc)})`,
      opacity: r2(o),
      easing: LIN,
    })
  }
  return out
}

function r2(n: number): number {
  return Math.round(n * 100) / 100
}

// ---------- 小物 ----------
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** コマの連続再生: count コマを step ms ごとに循環させる */
function loop(count: number, step: number, t0: number, t1: number, first = 0): [number, number][] {
  const out: [number, number][] = []
  let i = 0
  for (let t = t0; t < t1; t += step, i++) out.push([t, (first + i) % count])
  return out
}

const COLOR = {
  rail: '#0F5A4B',
  ticket: '#F5C842',
  gold: '#E3A912',
  goldLight: '#FFE9A0',
  white: '#FFFFFF',
  ink: '#17201D',
  kraft: '#D9B27C',
  kraftLight: '#EBD3AA',
  water: '#4FA7A0',
  waterLight: '#A9D8D2',
  warm: '#FFE7A0',
  pad: '#E5948A',
}

interface B {
  D: number
  H: number
  L: number
  R: number
  sz: number
  w: number
  stub: number
}

function mk(sprite: KotSprite, a: Partial<Omit<ActorSpec, 'sprite'>> & { frames: [number, number][] }, b: B, frame: number): ActorSpec {
  return {
    sprite,
    layer: a.layer ?? 'air',
    x: a.x ?? [],
    y: a.y ?? [],
    s: a.s ?? [],
    frames: a.frames,
    origin: a.origin ?? '50% 100%',
    rest: a.rest === undefined ? { x: b.H, frame } : a.rest,
  }
}

// 共通部品: ぽんと現れる（スカッシュ＆ストレッチ）
const popX = (H: number, t0 = 0): Key<XV>[] => [k(t0, { x: H, o: 0 }, LIN), k(t0 + 70, { x: H, o: 1 })]
const popY = (t0 = 0): Key<YV>[] => [k(t0, { y: 8 }, EO), k(t0 + 130, { y: -14 }, EI), k(t0 + 260, { y: 0 })]
const popS = (t0 = 0): Key<SV>[] => [
  k(t0, { sx: 0.5, sy: 0.5 }, EO),
  k(t0 + 130, { sx: 0.9, sy: 1.15 }, EIO),
  k(t0 + 260, { sx: 1.14, sy: 0.86 }, EO),
  k(t0 + 360, { sx: 1, sy: 1 }, EIO),
]

function dust(x: number, t: number, dir: number, size = 14): ParticleSpec {
  return { kind: 'dust', x, y: -4, t, dur: 420, vx: 26 * dir, vy: -16, s0: 0.5, s1: 1.4, size: size - 3, peak: 0.6, fadeAt: 0.35 }
}

const stars = (cx: number, cy: number, t: number, n: number, speed: number, colors: string[], seed: number, dur = 460): ParticleSpec[] => {
  const r = rng(seed)
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + r() * 0.5
    const sp = speed * (0.7 + r() * 0.6)
    return {
      kind: 'spark' as const,
      x: cx,
      y: cy,
      t: t + Math.round(r() * 40),
      dur,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      rot: (r() - 0.5) * 120,
      s0: 0.4,
      s1: 1,
      size: 12 + Math.round(r() * 4),
      color: colors[i % colors.length],
      fadeAt: 0.4,
    }
  })
}

const confetti = (cx: number, cy: number, t: number, n: number, colors: string[], seed: number, spread = 1): ParticleSpec[] => {
  const r = rng(seed)
  return Array.from({ length: n }, (_, i) => {
    const a = (-90 + (r() - 0.5) * 150 * spread) * (Math.PI / 180)
    const sp = 200 + r() * 140
    return {
      kind: 'confetti' as const,
      x: cx + (r() - 0.5) * 16,
      y: cy,
      t: t + Math.round(r() * 40),
      dur: 820,
      vx: Math.cos(a) * sp * 0.7 - 55,
      vy: Math.sin(a) * sp,
      g: 640,
      rot: (r() - 0.5) * 900,
      s0: 1,
      s1: 0.9,
      size: 6 + Math.round(r() * 3),
      color: colors[i % colors.length],
      fadeAt: 0.5,
    }
  })
}

const zs = (x: number, y: number, t0: number, n = 3, gap = 190, dur = 760): ParticleSpec[] =>
  Array.from({ length: n }, (_, i) => ({ kind: 'z' as const, x: x + i * 5, y: y - i * 3, t: t0 + i * gap, dur, vx: 8, vy: -26, s0: 0.6, s1: 1.15 + i * 0.1, size: 18, peak: 0.85, fadeAt: 0.45 }))

const pawPrint = (x: number, y: number, t: number, vx: number, vy: number, rot: number): ParticleSpec => ({
  kind: 'paw', x, y, t, dur: 560, vx, vy, g: 140, rot, s0: 0.3, s1: 1, size: 18, color: COLOR.pad, fadeAt: 0.5,
})

// ---------- 24 種類の振り付け ----------
type Builder = (b: B) => { actors: ActorSpec[]; particles: ParticleSpec[] }

const BUILD: Record<string, Builder> = {
  // 全力ダッシュ: 左から右へ駆け抜ける。足元に土煙
  dash: (b) => {
    const { D, L, R, sz } = b
    const bob: Key<YV>[] = []
    for (let t = 0; t <= D; t += 110) bob.push(k(t, { y: (t / 110) % 2 === 0 ? 0 : -3 }, EIO))
    const xAt = (t: number) => L + ((R - L) * t) / D
    const particles: ParticleSpec[] = []
    for (let t = 150; t <= 700; t += 85) {
      const px = xAt(t) + sz * 0.2
      if (px > -10 && px < b.w + 10) particles.push(dust(px, t, -1))
    }
    return {
      actors: [mk('run', { x: [k(0, { x: L, o: 1 }, LIN), k(D, { x: R })], y: bob, s: [k(0, { r: 2 })], frames: loop(8, 55, 0, D), rest: { x: b.H, frame: 5 } }, b, 5)],
      particles,
    }
  },

  // おさんぽ: 左から歩いてきて、だんだんゆっくりになって止まる
  stroll: (b) => {
    const { D, H } = b
    const steps = [90, 90, 90, 95, 105, 120, 140, 170]
    const frames: [number, number][] = []
    let t = 0
    steps.forEach((d, i) => {
      frames.push([t, i])
      t += d
    })
    return {
      actors: [
        mk(
          'walk',
          {
            x: [k(0, { x: H - 150, o: 0 }, LIN), k(130, { x: H - 130, o: 1 }, 'cubic-bezier(.3,.55,.4,1)'), k(D, { x: H })],
            y: [k(130, { y: 0 }, EIO), k(260, { y: -2.5 }, EIO), k(390, { y: 0 }, EIO), k(520, { y: -2 }, EIO), k(650, { y: 0 }, EIO), k(D, { y: 0 })],
            s: [k(0, {}), k(660, { sx: 1, sy: 1 }, EIO), k(740, { sx: 1.04, sy: 0.96 }, EO), k(D, { sx: 1, sy: 1 })],
            frames,
            rest: { x: H, frame: 7 },
          },
          b,
          7,
        ),
      ],
      particles: [],
    }
  },

  // ひょっこり: 切符の縁の後ろから顔を出し、まばたきして、ひっこむ
  hello: (b) => {
    const { D, H } = b
    return {
      actors: [
        mk(
          'peek',
          {
            layer: 'rise',
            x: [k(0, { x: H, o: 1 })],
            y: [k(0, { y: 54 }, BACK), k(240, { y: 0 }), k(640, { y: 0 }, EI), k(D, { y: 56 })],
            s: [k(0, { r: -3 }, EIO), k(420, { r: 2 }, EIO), k(640, { r: 0 })],
            frames: [[0, 2], [300, 1], [345, 0], [400, 1], [445, 2], [540, 3], [640, 2]],
            rest: { x: H, frame: 2 },
          },
          b,
          2,
        ),
      ],
      particles: [],
    }
  },

  // ちょこん: ぽんと現れて着地、まばたき
  sit: (b) => {
    const { D, H, sz } = b
    return {
      actors: [mk('idle', { x: [...popX(H), k(D, { x: H })], y: [...popY(), k(D, { y: 0 })], s: [...popS(), k(D, { sx: 1, sy: 1 })], frames: [[0, 0], [330, 1], [560, 2], [650, 3]], rest: { x: H, frame: 3 } }, b, 3)],
      particles: [dust(H + sz * 0.22, 250, -1), dust(H + sz * 0.78, 250, 1)],
    }
  },

  // ひとっとび: しゃがんで、跳んで、弧を描いて、つぶれて着地
  leap: (b) => {
    const { D, H, sz } = b
    const x0 = H - 150
    return {
      actors: [
        mk(
          'jump',
          {
            x: [k(0, { x: x0, o: 0 }, LIN), k(70, { x: x0, o: 1 }), k(210, { x: x0 }, LIN), k(640, { x: H }), k(D, { x: H })],
            y: [k(0, { y: 0 }, EO), k(210, { y: 0 }, EO), k(420, { y: -46 }, EI), k(640, { y: 0 }), k(D, { y: 0 })],
            s: [
              k(0, { sx: 1, sy: 1, r: 0 }, EIO),
              k(200, { sx: 1.12, sy: 0.82 }, EO),
              k(290, { sx: 0.92, sy: 1.14, r: -8 }, EIO),
              k(430, { sx: 0.96, sy: 1.06, r: 0 }, EIO),
              k(600, { sx: 0.97, sy: 1.04, r: 8 }, EO),
              k(640, { sx: 1.22, sy: 0.78, r: 0 }, EIO),
              k(750, { sx: 0.97, sy: 1.04 }, EIO),
              k(D, { sx: 1, sy: 1 }),
            ],
            frames: [[0, 0], [205, 1], [340, 2], [600, 2], [640, 3], [760, 0]],
            rest: { x: H, frame: 0 },
          },
          b,
          0,
        ),
      ],
      particles: [dust(H + sz * 0.2, 640, -1, 16), dust(H + sz * 0.8, 640, 1, 16)],
    }
  },

  // すやすや: ふわっと降りてきて丸くなり、小さな z が昇る
  nap: (b) => {
    const { D, H, sz } = b
    return {
      actors: [
        mk(
          'sleep',
          {
            x: [k(0, { x: H, o: 0 }, LIN), k(140, { x: H, o: 1 })],
            y: [k(0, { y: -30 }, 'cubic-bezier(.3,.7,.4,1)'), k(470, { y: 0 }), k(D, { y: 0 })],
            s: [k(0, { sx: 0.96, sy: 1.04 }, EIO), k(470, { sx: 1.08, sy: 0.9 }, EO), k(610, { sx: 0.98, sy: 1.03 }, EIO), k(D, { sx: 1, sy: 1 })],
            frames: [[0, 0], [480, 1], [640, 2], [780, 3]],
            rest: { x: H, frame: 0 },
          },
          b,
          0,
        ),
      ],
      particles: [...zs(H + sz * 0.3, -sz * 0.55, 400, 2, 150, 520), dust(H + sz * 0.5, 460, 1, 12)],
    }
  },

  // ハイタッチ: ぽんと現れ、手を振ってから、ぐっとタッチ。肉球スタンプが舞う
  paw: (b) => {
    const { D, H, sz } = b
    const px = H + 8 + sz * 0.82
    const py = -sz * 0.6
    return {
      actors: [
        mk(
          'punch',
          {
            x: [...popX(H), k(380, { x: H }, EO), k(440, { x: H + 8 }), k(580, { x: H + 8 }, EIO), k(D, { x: H })],
            y: [...popY(), k(D, { y: 0 })],
            s: [...popS(0), k(380, { sx: 1, sy: 1 }, EO), k(440, { sx: 1.12, sy: 0.92 }, EIO), k(530, { sx: 0.97, sy: 1.04 }, EIO), k(640, { sx: 1, sy: 1 })],
            frames: [[0, 0], [400, 1], [700, 0]],
            rest: { x: H, frame: 0 },
          },
          b,
          0,
        ),
      ],
      particles: [pawPrint(px - 4, py, 440, -6, -78, 30), pawPrint(px - 10, py + 8, 500, 30, -44, -25), pawPrint(px - 14, py - 4, 470, -34, -88, 15), dust(H + sz * 0.22, 250, -1)],
    }
  },

  // ごろん: ころころ転がってきて、おなかを見せて着地
  flop: (b) => {
    const { D, H, sz } = b
    const x0 = H - 130
    return {
      actors: [
        mk(
          'belly',
          {
            origin: '50% 64%',
            x: [k(0, { x: x0, o: 0 }, LIN), k(60, { x: x0 + 6, o: 1 }, 'cubic-bezier(.3,.5,.4,1)'), k(560, { x: H }), k(D, { x: H })],
            y: [k(0, { y: 0 }, EO), k(170, { y: -18 }, EIO), k(400, { y: -8 }, EI), k(560, { y: 0 }, EO), k(640, { y: -4 }, EI), k(700, { y: 0 }), k(D, { y: 0 })],
            s: [
              k(0, { r: -360, sx: 1, sy: 1 }, 'cubic-bezier(.25,.4,.4,1)'),
              k(550, { r: 0 }, EIO),
              k(560, { sx: 1.18, sy: 0.82, r: 0 }, EO),
              k(640, { sx: 0.97, sy: 1.05, r: 3 }, EIO),
              k(720, { sx: 1, sy: 1, r: -3 }, EIO),
              k(800, { r: 0 }),
              k(D, { r: 0 }),
            ],
            frames: [[0, 0], [545, 1]],
            rest: { x: H, frame: 1 },
          },
          b,
          1,
        ),
      ],
      particles: [dust(H + sz * 0.2, 560, -1, 16), dust(H + sz * 0.85, 560, 1, 16)],
    }
  },

  // のびのび: 伸びをしながらふわっと着き、座ってあくび（少しふくらむ）
  wake: (b) => {
    const { D, H } = b
    return {
      actors: [
        mk(
          'stretch',
          {
            x: [k(0, { x: H, o: 0 }, LIN), k(130, { x: H, o: 1 })],
            y: [k(0, { y: -12 }, 'cubic-bezier(.3,.7,.4,1)'), k(340, { y: 0 }), k(D, { y: 0 })],
            s: [
              k(0, { sx: 0.98, sy: 1.02 }, EIO),
              k(340, { sx: 1.1, sy: 0.88 }, EO),
              k(440, { sx: 0.98, sy: 1.03 }, EIO),
              k(560, { sx: 0.96, sy: 1.09 }, EIO),
              k(760, { sx: 1, sy: 1 }),
              k(D, { sx: 1, sy: 1 }),
            ],
            frames: [[0, 1], [440, 0]],
            rest: { x: H, frame: 0 },
          },
          b,
          0,
        ),
      ],
      particles: [],
    }
  },

  // 明細チェック: 縁の後ろからせり上がり、レシートを読んだまま小さくうなずく。逃げない
  read: (b) => {
    const { D, H } = b
    return {
      actors: [
        mk(
          'receipt',
          {
            layer: 'rise',
            x: [k(0, { x: H, o: 1 })],
            y: [k(0, { y: 62 }, EO), k(300, { y: -5 }, EIO), k(390, { y: 0 }), k(D, { y: 0 })],
            s: [k(390, { r: 0, sy: 1 }, EIO), k(480, { r: 3.5, sy: 0.98 }, EIO), k(570, { r: -1, sy: 1 }, EIO), k(660, { r: 3, sy: 0.98 }, EIO), k(770, { r: 0, sy: 1 })],
            frames: [[0, 0]],
            rest: { x: H, frame: 0 },
          },
          b,
          0,
        ),
      ],
      particles: [],
    }
  },

  // 箱の中から: 箱ごと現れ、ごそごそ揺れて、ぴょんと顔を出す
  parcel: (b) => {
    const { D, H, sz } = b
    const cx = H + sz * 0.5
    const cy = -sz * 0.72
    const bits: ParticleSpec[] = Array.from({ length: 6 }, (_, i) => {
      const a = (-160 + i * 28) * (Math.PI / 180)
      return {
        kind: 'paper' as const,
        x: cx,
        y: cy,
        t: 750 + i * 12,
        dur: 640,
        vx: Math.cos(a) * 110,
        vy: Math.sin(a) * 190,
        g: 560,
        rot: (i % 2 ? 1 : -1) * 260,
        size: 9,
        color: i % 2 ? COLOR.kraft : COLOR.kraftLight,
        fadeAt: 0.4,
      }
    })
    return {
      actors: [
        mk(
          'box',
          {
            x: [...popX(H), k(D, { x: H })],
            y: [...popY(), k(660, { y: 0 }, EO), k(770, { y: -16 }, EI), k(880, { y: 0 }), k(D, { y: 0 })],
            s: [
              ...popS(),
              k(370, { r: 0 }, EIO),
              k(420, { r: -4 }, EIO),
              k(470, { r: 4 }, EIO),
              k(530, { r: -4 }, EIO),
              k(590, { r: 3 }, EIO),
              k(650, { r: 0, sx: 1.1, sy: 0.88 }, EO),
              k(760, { sx: 0.92, sy: 1.16 }, EIO),
              k(880, { sx: 1.1, sy: 0.9 }, EIO),
              k(1000, { sx: 1, sy: 1 }),
              k(D, { sx: 1, sy: 1 }),
            ],
            frames: [[0, 0], [740, 1]],
            rest: { x: H, frame: 1 },
          },
          b,
          1,
        ),
      ],
      particles: [...bits, dust(H + sz * 0.25, 880, -1), dust(H + sz * 0.8, 880, 1)],
    }
  },

  // レシート泥棒: レシートを咥え、きょろっとして、全力で逃げる（唯一の「逃げる」）
  thief: (b) => {
    const { D, H, R, sz } = b
    const xp = (t: number) => H - 8 + (R - H + 8) * Math.pow(Math.max(0, (t - 730) / (D - 730)), 2.3)
    const parts: ParticleSpec[] = []
    for (const t of [790, 860, 930, 1000]) {
      const x = xp(t)
      if (x < b.w + 20) parts.push({ kind: 'line', x: x - 6, y: -sz * 0.34 + ((t / 70) % 3) * 6, t, dur: 220, vx: -80, size: 22, peak: 0.55, fadeAt: 0.3 })
    }
    for (const t of [820, 900, 970, 1020]) {
      const x = xp(t)
      if (x < b.w) parts.push({ kind: 'paper', x: x + sz * 0.7, y: -sz * 0.3, t, dur: 470, vx: -50, vy: -40, g: 340, rot: 240, size: 9, color: COLOR.white, fadeAt: 0.5 })
    }
    return {
      actors: [
        mk(
          'receipt',
          {
            x: [...popX(H), k(560, { x: H }, EO), k(640, { x: H - 8 }, LIN), k(730, { x: H - 8 }, RUSH), k(D, { x: R })],
            y: [
              ...popY(),
              k(500, { y: 0 }, EO),
              k(545, { y: -12 }, EI),
              k(600, { y: 0 }, LIN),
              k(740, { y: 0 }, EIO),
              k(830, { y: -3 }, EIO),
              k(920, { y: 0 }, EIO),
              k(1010, { y: -3 }, EIO),
              k(1100, { y: 0 }, EIO),
              k(D, { y: -2 }),
            ],
            s: [
              ...popS(),
              k(370, { r: 0, sy: 1 }, EIO),
              k(420, { r: 3, sy: 0.98 }, EIO),
              k(470, { r: -1, sy: 1 }, EO),
              k(600, { sx: 1.1, sy: 0.84 }, EIO),
              k(720, { sx: 1.16, sy: 0.86 }, EO),
              k(790, { sx: 0.92, sy: 1.06, r: 3 }, EIO),
              k(870, { sx: 1, sy: 1, r: 3 }),
              k(D, { r: 3 }),
            ],
            frames: [[0, 0], [710, 1]],
            rest: { x: H, frame: 0 },
          },
          b,
          0,
        ),
      ],
      particles: [...parts, dust(H + sz * 0.25, 260, -1)],
    }
  },

  // コインに夢中: お尻をふりふり、ぺしっとコインをはじく。きらり
  bat: (b) => {
    const { D, H, sz } = b
    const cx = H + sz * 0.18 - 8
    const cy = -sz * 0.27
    return {
      actors: [
        mk(
          'coin',
          {
            x: [...popX(H), k(660, { x: H }, EO), k(710, { x: H - 8 }, EIO), k(830, { x: H - 8 }, EIO), k(1010, { x: H })],
            y: [...popY(), k(D, { y: 0 })],
            s: [
              ...popS(),
              k(370, { r: 0, sx: 1, sy: 1 }, EIO),
              k(410, { sx: 1.05, sy: 0.96, r: -2 }, EIO),
              k(460, { sx: 0.97, sy: 1.03, r: 2 }, EIO),
              k(520, { sx: 1.05, sy: 0.96, r: -2 }, EIO),
              k(580, { sx: 0.97, sy: 1.03, r: 2 }, EIO),
              k(650, { sx: 1.1, sy: 0.88, r: 0 }, EO),
              k(720, { sx: 0.95, sy: 1.06 }, EIO),
              k(880, { sx: 1, sy: 1 }),
              k(D, { sx: 1, sy: 1 }),
            ],
            frames: [[0, 0], [690, 1], [940, 0]],
            rest: { x: H, frame: 0 },
          },
          b,
          0,
        ),
      ],
      particles: [...stars(cx, cy, 720, 5, 70, [COLOR.gold, COLOR.white, COLOR.goldLight], 11), ...stars(cx - 4, cy - 4, 930, 3, 40, [COLOR.gold], 12, 380)],
    }
  },

  // 猫パンチ: 身を低くして狙い、ぴょんと飛びかかって一発。星が散る。そのあとぴょこんと戻る
  pounce: (b) => {
    const { D, sz } = b
    // 右端の半券の上で跳び込むと画面の外へ出てしまうので、少し手前（左）から構える
    const H = b.H - 34
    const ix = H + 26 + sz * 0.88
    const iy = -sz * 0.52
    return {
      actors: [
        mk(
          'punch',
          {
            x: [...popX(H), k(560, { x: H }, EO), k(760, { x: H + 26 }, LIN), k(960, { x: H + 26 }, EIO), k(D, { x: H })],
            y: [...popY(), k(580, { y: 0 }, EO), k(680, { y: -26 }, EI), k(765, { y: 0 }, LIN), k(970, { y: 0 }, EO), k(1070, { y: -9 }, EI), k(1160, { y: 0 }), k(D, { y: 0 })],
            s: [
              ...popS(),
              k(370, { sx: 1, sy: 1, r: 0 }, EO),
              k(450, { sx: 1.1, sy: 0.86 }, EIO),
              k(520, { sx: 1.14, sy: 0.82, r: -2 }, EIO),
              k(570, { sx: 1.1, sy: 0.86, r: 2 }, EO),
              k(630, { sx: 0.9, sy: 1.18, r: 0 }, EIO),
              k(710, { sx: 0.94, sy: 1.08, r: 6 }, EI),
              k(765, { sx: 1.2, sy: 0.8, r: 0 }, EIO),
              k(860, { sx: 0.98, sy: 1.03 }, EIO),
              k(980, { sx: 1, sy: 1 }),
              k(D, { sx: 1, sy: 1 }),
            ],
            frames: [[0, 0], [610, 1], [980, 0]],
            rest: { x: b.H, frame: 1 },
          },
          b,
          1,
        ),
      ],
      particles: [...stars(ix, iy, 770, 6, 95, [COLOR.ticket, COLOR.rail, COLOR.white], 21), dust(H + 26 + sz * 0.2, 765, -1)],
    }
  },

  // へそ天すべり: あお向けのまま滑ってきて、ぽよんと弾んで止まる
  tumble: (b) => {
    const { D, H, L, sz } = b
    const ease = (u: number) => 1 - Math.pow(1 - u, 3)
    const parts: ParticleSpec[] = []
    for (let t = 80; t <= 480; t += 90) {
      const x = L + (H + 6 - L) * ease(t / 620) + sz * 0.5
      if (x > 0) parts.push(dust(x, t, -1, 12))
    }
    return {
      actors: [
        mk(
          'belly',
          {
            origin: '50% 70%',
            x: [k(0, { x: L, o: 1 }, 'cubic-bezier(.1,.65,.3,1)'), k(620, { x: H + 6 }, EO), k(760, { x: H - 8 }, EIO), k(880, { x: H + 3 }, EIO), k(990, { x: H }), k(D, { x: H })],
            y: [k(620, { y: 0 }, EO), k(690, { y: -10 }, EI), k(760, { y: 0 }, EO), k(820, { y: -3 }, EI), k(870, { y: 0 }), k(D, { y: 0 })],
            s: [
              k(0, { r: 0 }, EIO),
              k(300, { r: -6 }, EIO),
              k(620, { r: 4, sx: 1.1, sy: 0.9 }, EIO),
              k(700, { sx: 0.96, sy: 1.06, r: -3 }, EIO),
              k(880, { sx: 1, sy: 1, r: 2 }, EIO),
              k(990, { r: 0 }),
              k(D, { r: 0 }),
            ],
            frames: [[0, 1]],
            rest: { x: H, frame: 1 },
          },
          b,
          1,
        ),
      ],
      particles: [...parts, dust(H + 6 + sz * 0.2, 640, -1, 16), dust(H + 6 + sz * 0.85, 640, 1, 16)],
    }
  },

  // カードサーフィン: カードに乗って弧を描いて滑り込み、水しぶきをあげて着地
  skate: (b) => {
    const { D, H, L, sz } = b
    const xp = (t: number) => L + (H + 6 - L) * (1 - Math.pow(1 - Math.min(1, t / 760), 2))
    const parts: ParticleSpec[] = []
    for (let t = 90; t <= 700; t += 85) {
      const x = xp(t)
      if (x > -20) parts.push({ kind: 'drop', x: x + sz * 0.1, y: -sz * 0.12, t, dur: 480, vx: -40, vy: -80, g: 460, size: 7, color: t % 170 < 85 ? COLOR.water : COLOR.waterLight, fadeAt: 0.55 })
    }
    for (let i = 0; i < 6; i++) {
      const a = (-170 + i * 30) * (Math.PI / 180)
      parts.push({ kind: 'drop', x: H + sz * 0.5, y: -sz * 0.08, t: 770, dur: 560, vx: Math.cos(a) * 120, vy: Math.sin(a) * 150, g: 520, size: 7, color: i % 2 ? COLOR.water : COLOR.waterLight, fadeAt: 0.5 })
    }
    return {
      actors: [
        mk(
          'surf',
          {
            origin: '50% 75%',
            x: [k(0, { x: L, o: 1 }, 'cubic-bezier(.25,.55,.4,1)'), k(760, { x: H + 6 }, EO), k(900, { x: H }), k(D, { x: H })],
            y: [k(0, { y: 0 }, EO), k(330, { y: -34 }, EI), k(760, { y: 0 }), k(D, { y: 0 })],
            s: [
              k(0, { r: -10, sx: 1, sy: 1 }, EIO),
              k(330, { r: -2 }, EIO),
              k(700, { r: 10 }, EO),
              k(760, { r: -2, sx: 1.14, sy: 0.86 }, EIO),
              k(870, { r: 2, sx: 0.98, sy: 1.03 }, EIO),
              k(980, { r: 0, sx: 1, sy: 1 }),
              k(D, { r: 0 }),
            ],
            frames: [[0, 1], [765, 0]],
            rest: { x: H, frame: 0 },
          },
          b,
          0,
        ),
      ],
      particles: parts,
    }
  },

  // 王様コット: 縁の後ろからゆっくり昇り、王冠が光ってきらめく
  king: (b) => {
    const { D, H, sz } = b
    const cx = H + sz * 0.46
    const cy = -sz * 0.74
    const sp = (t: number, dx: number, dy: number, size: number): ParticleSpec => ({ kind: 'spark', x: cx + dx, y: cy + dy, t, dur: 560, vy: -10, s0: 0.3, s1: 1, size, color: COLOR.gold, fadeAt: 0.45 })
    return {
      actors: [
        mk(
          'crown',
          {
            layer: 'rise',
            x: [k(0, { x: H, o: 1 })],
            y: [k(0, { y: 64 }, 'cubic-bezier(.2,.8,.25,1)'), k(560, { y: -3 }, EIO), k(670, { y: 0 }), k(D, { y: 0 })],
            s: [k(0, { sx: 1, sy: 1 }, EIO), k(560, { sx: 1, sy: 1 }, EO), k(650, { sx: 1.08, sy: 0.92 }, EIO), k(740, { sx: 0.96, sy: 1.07 }, EIO), k(850, { sx: 1, sy: 1 })],
            frames: [[0, 0], [650, 1]],
            rest: { x: H, frame: 1 },
          },
          b,
          1,
        ),
      ],
      particles: [
        { kind: 'glow', x: cx, y: cy + 4, t: 720, dur: 520, s0: 0.5, s1: 1.5, size: 50, color: COLOR.gold, peak: 0.7, fadeAt: 0.4, front: true },
        { kind: 'glow', x: cx, y: cy + 4, t: 1240, dur: 480, s0: 0.5, s1: 1.4, size: 50, color: COLOR.gold, peak: 0.6, fadeAt: 0.4, front: true },
        sp(780, 26, -4, 14),
        sp(880, -26, -10, 12),
        sp(980, 12, -24, 12),
        sp(1080, -14, 10, 10),
        sp(1180, 30, 8, 12),
        sp(1290, -4, -26, 14),
      ],
    }
  },

  // コット大行進: 3 匹が少しずつずれて、高さを変えながら跳ねて通り過ぎる
  parade: (b) => {
    const { D, L, R, sz } = b
    const T = D - 330
    const lanes = [
      { d: 0, lane: 0, sc: 1 },
      { d: 150, lane: 14, sc: 0.92 },
      { d: 300, lane: 28, sc: 0.84 },
    ]
    const make = (d: number, lane: number, sc: number, lead: boolean): ActorSpec => {
      const y: Key<YV>[] = [k(0, { y: -lane })]
      for (let t = d; t + 78 < d + T; t += 156) {
        y.push(k(t, { y: -lane }, EO), k(t + 78, { y: -lane - 7 }, EI))
      }
      y.push(k(d + T, { y: -lane }))
      return mk(
        'run',
        {
          x: [k(0, { x: L, o: 0 }, LIN), k(d, { x: L, o: 1 }, LIN), k(d + T, { x: R })],
          y,
          s: [k(0, { sx: sc, sy: sc, r: 1.5 })],
          frames: d > 0 ? [[0, 0], ...loop(8, 78, d, d + T)] : loop(8, 78, d, d + T),
          rest: lead ? { x: b.H, frame: 5 } : null,
        },
        b,
        5,
      )
    }
    const parts: ParticleSpec[] = []
    for (let t = 160; t < T; t += 120) {
      const px = L + ((R - L) * t) / T + sz * 0.2
      if (px > -10 && px < b.w + 10) parts.push(dust(px, t, -1, 13))
    }
    return { actors: [make(lanes[2].d, lanes[2].lane, lanes[2].sc, false), make(lanes[1].d, lanes[1].lane, lanes[1].sc, false), make(lanes[0].d, lanes[0].lane, lanes[0].sc, true)], particles: parts }
  },

  // どアップ: 切符の半券の窓から、大きな顔がぬっと覗く。まばたき、ウインク
  giant: (b) => {
    const { D, sz, stub } = b
    const sx0 = (stub - sz) / 2
    return {
      actors: [
        mk(
          'peek',
          {
            layer: 'stub',
            x: [k(0, { x: sx0, o: 1 })],
            y: [k(0, { y: 120 }, BACK), k(400, { y: 0 }), k(D, { y: 0 })],
            s: [
              k(0, { sx: 1.6, sy: 1.6, r: 0 }, EIO),
              k(400, { sx: 1.5, sy: 1.72 }, EO),
              k(500, { sx: 1.64, sy: 1.56 }, EIO),
              k(600, { sx: 1.6, sy: 1.6, r: -2 }, EIO),
              k(950, { r: 2 }, EIO),
              k(1300, { r: -1.5 }, EIO),
              k(D, { r: 0 }),
            ],
            frames: [[0, 2], [700, 1], [745, 0], [800, 1], [845, 2], [1100, 3], [1250, 2], [1400, 1], [1445, 0], [1490, 1], [1535, 2]],
            rest: { x: sx0, frame: 2, sx: 1.6, sy: 1.6 },
          },
          b,
          2,
        ),
      ],
      particles: [],
    }
  },

  // 王様の着地: しゃがんで高く跳び、ずしっと着地。金の紙吹雪
  royal: (b) => {
    const { D, H, sz } = b
    return {
      actors: [
        mk(
          'crown',
          {
            x: [...popX(H), k(D, { x: H })],
            y: [k(0, { y: 8 }, EO), k(120, { y: -10 }, EI), k(230, { y: 0 }), k(570, { y: 0 }, EO), k(770, { y: -66 }, EI), k(970, { y: 0 }, EO), k(1070, { y: -9 }, EI), k(1150, { y: 0 }), k(D, { y: 0 })],
            s: [
              k(0, { sx: 0.5, sy: 0.5 }, EO),
              k(120, { sx: 0.9, sy: 1.15 }, EIO),
              k(230, { sx: 1.14, sy: 0.86 }, EO),
              k(330, { sx: 1, sy: 1 }, EIO),
              k(470, { sx: 1.12, sy: 0.84 }, EO),
              k(570, { sx: 1.14, sy: 0.8 }, EIO),
              k(630, { sx: 0.9, sy: 1.18, r: 0 }, EIO),
              k(770, { sx: 0.97, sy: 1.05, r: -6 }, EIO),
              k(900, { r: 4 }, EO),
              k(970, { sx: 1.22, sy: 0.76, r: 0 }, EIO),
              k(1070, { sx: 0.96, sy: 1.06 }, EIO),
              k(1150, { sx: 1.08, sy: 0.92 }, EIO),
              k(1250, { sx: 1, sy: 1 }),
              k(D, { sx: 1, sy: 1 }),
            ],
            frames: [[0, 0], [610, 1]],
            rest: { x: H, frame: 1 },
          },
          b,
          1,
        ),
      ],
      particles: [
        ...confetti(H + sz * 0.5, -sz * 0.3, 975, 24, [COLOR.ticket, COLOR.gold, COLOR.goldLight, COLOR.white], 31),
        dust(H + sz * 0.18, 970, -1, 16),
        dust(H + sz * 0.82, 970, 1, 16),
        { kind: 'spark', x: H + sz * 0.46 + 26, y: -sz * 0.8, t: 1250, dur: 480, s0: 0.3, s1: 1, size: 14, color: COLOR.gold, fadeAt: 0.4 },
      ],
    }
  },

  // 朝のあくび: 淡い光の中、伸びをしながらゆっくり昇り、大きくあくび
  morning: (b) => {
    const { D, H, sz } = b
    return {
      actors: [
        mk(
          'stretch',
          {
            layer: 'rise',
            x: [k(0, { x: H, o: 1 })],
            y: [k(0, { y: 66 }, 'cubic-bezier(.25,.7,.3,1)'), k(700, { y: -2 }, EIO), k(810, { y: 0 }), k(D, { y: 0 })],
            s: [
              k(0, { sx: 1, sy: 1 }, EIO),
              k(400, { sx: 1.04, sy: 0.97 }, EIO),
              k(700, { sx: 1.08, sy: 0.94 }, EO),
              k(830, { sx: 0.97, sy: 1.06 }, EIO),
              k(1030, { sx: 0.95, sy: 1.1 }, EIO),
              k(1320, { sx: 1, sy: 1 }),
            ],
            frames: [[0, 1], [820, 0]],
            rest: { x: H, frame: 0 },
          },
          b,
          0,
        ),
      ],
      particles: [
        { kind: 'glow', x: H + sz * 0.5, y: -sz * 0.4, t: 0, dur: 1500, s0: 0.6, s1: 1.15, size: 112, color: COLOR.warm, peak: 0.6, fadeAt: 0.7 },
        { kind: 'spark', x: H + sz * 0.88, y: -sz * 0.78, t: 950, dur: 520, vy: -10, s0: 0.3, s1: 1, size: 11, color: COLOR.gold, fadeAt: 0.4 },
        { kind: 'spark', x: H + sz * 0.1, y: -sz * 0.6, t: 1080, dur: 520, vy: -10, s0: 0.3, s1: 1, size: 9, color: COLOR.gold, fadeAt: 0.4 },
      ],
    }
  },

  // おやすみ: ゆっくり降りて丸くなる。三日月が昇り、z が漂う
  night: (b) => {
    const { D, H, sz } = b
    return {
      actors: [
        mk(
          'sleep',
          {
            x: [k(0, { x: H, o: 0 }, LIN), k(260, { x: H, o: 1 })],
            y: [k(0, { y: -34 }, 'cubic-bezier(.3,.7,.4,1)'), k(760, { y: 0 }), k(D, { y: 0 })],
            s: [
              k(0, { sx: 0.96, sy: 1.04 }, EIO),
              k(760, { sx: 1.08, sy: 0.9 }, EO),
              k(920, { sx: 0.98, sy: 1.03 }, EIO),
              k(1020, { sx: 1, sy: 1 }, EIO),
              k(1280, { sx: 1.015, sy: 1.03 }, EIO),
              k(1520, { sx: 1, sy: 1 }),
              k(D, { sx: 1, sy: 1 }),
            ],
            frames: [[0, 0], [800, 1], [1100, 2], [1400, 3]],
            rest: { x: H, frame: 0 },
          },
          b,
          0,
        ),
      ],
      particles: [
        { kind: 'moon', x: H + sz * 0.82, y: -sz * 0.98, t: 450, dur: 1150, vy: -6, s0: 0.5, s1: 1, size: 24, color: COLOR.rail, fadeAt: 0.75 },
        { kind: 'spark', x: H + sz * 0.5, y: -sz * 1.08, t: 800, dur: 600, s0: 0.3, s1: 1, size: 10, color: COLOR.rail, peak: 0.7, fadeAt: 0.4 },
        { kind: 'spark', x: H + sz * 1.08, y: -sz * 0.78, t: 1000, dur: 600, s0: 0.3, s1: 1, size: 9, color: COLOR.rail, peak: 0.7, fadeAt: 0.4 },
        ...zs(H + sz * 0.3, -sz * 0.55, 800, 3, 170, 700),
      ],
    }
  },

  // 小銭ころころ: コインのように転がってきて、ふらつきながら倒れず立ち、きらり
  cash: (b) => {
    const { D, H, L, sz } = b
    return {
      actors: [
        mk(
          'coin',
          {
            origin: '50% 62%',
            x: [k(0, { x: L, o: 1 }, 'cubic-bezier(.2,.5,.4,1)'), k(980, { x: H }), k(D, { x: H })],
            y: [k(0, { y: -8 }, LIN), k(960, { y: -8 }, EI), k(1050, { y: 0 }, LIN), k(1400, { y: 0 }, EO), k(1480, { y: -8 }, EI), k(1560, { y: 0 }), k(D, { y: 0 })],
            s: [
              k(0, { r: 0, sx: 1, sy: 1 }, 'cubic-bezier(.2,.5,.4,1)'),
              k(980, { r: 720 }, EIO),
              k(1040, { r: 734, sx: 1.12, sy: 0.88 }, EIO),
              k(1120, { r: 712, sx: 0.98, sy: 1.03 }, EIO),
              k(1200, { r: 726, sx: 1, sy: 1 }, EIO),
              k(1280, { r: 716 }, EIO),
              k(1360, { r: 722 }, EIO),
              k(1440, { r: 720 }),
              k(D, { r: 720 }),
            ],
            frames: [[0, 0]],
            rest: { x: H, frame: 0 },
          },
          b,
          0,
        ),
      ],
      particles: [
        ...stars(H + sz * 0.22, -sz * 0.3, 1060, 5, 80, [COLOR.gold, COLOR.white, COLOR.goldLight], 41),
        dust(H + sz * 0.2, 1040, -1, 14),
        dust(H + sz * 0.82, 1040, 1, 14),
      ],
    }
  },

  // カードで出発: カードに乗ってゆらゆら出発待ち、ぐっと溜めて、ひゅーんと切符の縁沿いに去る
  card: (b) => {
    const { D, H, R, sz } = b
    const t0 = 830
    const xp = (t: number) => H - 12 + (R - H + 12) * Math.pow(Math.max(0, (t - t0) / (D - t0)), 2.1)
    const parts: ParticleSpec[] = [
      { kind: 'drop', x: H + sz * 0.5, y: -sz * 0.1, t: 260, dur: 420, vx: -50, vy: -70, g: 460, size: 7, color: COLOR.waterLight, fadeAt: 0.5 },
      { kind: 'drop', x: H + sz * 0.62, y: -sz * 0.1, t: 300, dur: 420, vx: 50, vy: -60, g: 460, size: 7, color: COLOR.water, fadeAt: 0.5 },
    ]
    for (let t = 900; t < D - 280; t += 80) {
      const x = xp(t)
      if (x < b.w + 10) parts.push({ kind: 'drop', x: x + sz * 0.22, y: -sz * 0.12, t, dur: 460, vx: -70, vy: -70, g: 440, size: 7, color: t % 160 < 80 ? COLOR.water : COLOR.waterLight, fadeAt: 0.5 })
    }
    const bob: Key<YV>[] = [k(0, { y: 8 }, EO), k(130, { y: -14 }, EI), k(260, { y: 0 }, EIO), k(380, { y: 0 }, EIO), k(480, { y: -3 }, EIO), k(580, { y: 0 }, EIO), k(680, { y: -3 }, EIO), k(790, { y: 0 }, EIO)]
    for (let i = 0; i < 4; i++) {
      bob.push(k(t0 + 20 + i * 190, { y: -6 }, EIO), k(t0 + 115 + i * 190, { y: 0 }, EIO))
    }
    return {
      actors: [
        mk(
          'surf',
          {
            origin: '50% 75%',
            x: [...popX(H), k(700, { x: H }, EO), k(t0, { x: H - 12 }, RUSH), k(D, { x: R })],
            y: bob,
            s: [
              ...popS(),
              k(420, { r: 0, sx: 1, sy: 1 }, EIO),
              k(540, { r: -3 }, EIO),
              k(660, { r: 3 }, EIO),
              k(t0 - 40, { r: -6, sx: 1.08, sy: 0.92 }, EO),
              k(t0 + 60, { r: 4, sx: 0.96, sy: 1.04 }, EIO),
              k(D, { r: 4, sx: 1, sy: 1 }),
            ],
            frames: [[0, 0], [t0 + 10, 1]],
            rest: { x: H, frame: 0 },
          },
          b,
          0,
        ),
      ],
      particles: parts,
    }
  },

  // 全部確定: 左から跳んできて、すとんと着地。紙吹雪（レール緑・切符の黄・白・墨）
  cheer: (b) => {
    const { D, H, sz } = b
    const x0 = H - 170
    return {
      actors: [
        mk(
          'jump',
          {
            x: [k(0, { x: x0, o: 0 }, LIN), k(70, { x: x0, o: 1 }), k(290, { x: x0 }, LIN), k(880, { x: H }), k(D, { x: H })],
            y: [k(0, { y: 0 }, EO), k(290, { y: 0 }, EO), k(570, { y: -60 }, EI), k(880, { y: 0 }, EO), k(980, { y: -8 }, EI), k(1060, { y: 0 }), k(D, { y: 0 })],
            s: [
              k(0, { sx: 1, sy: 1, r: 0 }, EIO),
              k(280, { sx: 1.12, sy: 0.82 }, EO),
              k(370, { sx: 0.92, sy: 1.14, r: -8 }, EIO),
              k(580, { sx: 0.96, sy: 1.06, r: 0 }, EIO),
              k(840, { sx: 0.97, sy: 1.04, r: 8 }, EO),
              k(880, { sx: 1.22, sy: 0.78, r: 0 }, EIO),
              k(990, { sx: 0.97, sy: 1.04 }, EIO),
              k(1100, { sx: 1, sy: 1 }),
              k(D, { sx: 1, sy: 1 }),
            ],
            frames: [[0, 0], [290, 1], [440, 2], [840, 2], [880, 3], [1060, 0]],
            rest: { x: H, frame: 0 },
          },
          b,
          0,
        ),
      ],
      particles: [
        ...confetti(H + sz * 0.5, -sz * 0.35, 885, 30, [COLOR.rail, COLOR.ticket, COLOR.white, COLOR.ink, COLOR.ticket, COLOR.rail], 51, 1.2),
        dust(H + sz * 0.2, 880, -1, 16),
        dust(H + sz * 0.8, 880, 1, 16),
      ],
    }
  },
}

export const CHEER_ID = 'cheer'
export const CHEER_MS = 1600

/** 振り付けのある id か（図鑑の 24 種 + 完了の演出） */
export function hasPlan(id: string): boolean {
  return id in BUILD
}

export function planFor(id: string, ctx: Ctx): Plan | null {
  const build = BUILD[id]
  if (!build) return null
  const effect = kotById(id)
  const D = id === CHEER_ID ? CHEER_MS : effect?.ms
  if (D === undefined) return null
  const sz = ctx.size
  const b: B = { D, H: ctx.width - ctx.stub / 2 - sz / 2, L: -sz - 8, R: ctx.width + 24, sz, w: ctx.width, stub: ctx.stub }
  const out = build(b)
  const sprite = out.actors[out.actors.length - 1].sprite
  return { id, total: D, sprite, actors: out.actors, particles: out.particles }
}

/** 静止ポーズ（動き軽減用）。rise 層のものは y=0 なので air 層に置く */
export function restPoses(plan: Plan): { actor: ActorSpec; rest: Rest; layer: 'air' | 'stub' }[] {
  const out: { actor: ActorSpec; rest: Rest; layer: 'air' | 'stub' }[] = []
  for (const a of plan.actors) if (a.rest) out.push({ actor: a, rest: a.rest, layer: a.layer === 'stub' ? 'stub' : 'air' })
  return out
}

/** 最後のコマ番号（図鑑のサムネイル用） */
export function lastFrame(sprite: KotSprite): number {
  return SPRITE_FRAMES[sprite] - 1
}

/** 各アニメーションの終了時刻の最大値（テスト・検証用） */
export function endTimes(plan: Plan): { actors: number; particles: number } {
  const lastT = (keys: Key<unknown>[]) => keys.reduce((m, key) => Math.max(m, key.t), 0)
  let actors = 0
  for (const a of plan.actors) actors = Math.max(actors, lastT(a.x), lastT(a.y), lastT(a.s), ...a.frames.map((f) => f[0]))
  const particles = plan.particles.reduce((m, p) => Math.max(m, p.t + p.dur), 0)
  return { actors, particles }
}

const BACK_KINDS: ReadonlySet<ParticleKind> = new Set(['dust', 'glow', 'line'])
/** 猫より手前に描く粒子か */
export function isFront(p: ParticleSpec): boolean {
  return p.front ?? !BACK_KINDS.has(p.kind)
}
