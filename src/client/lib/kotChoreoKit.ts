/**
 * コットの演出の振り付け（純粋なデータ）。DOM にも React にも触れず、描画側（KotStage）が WAAPI に変換する。
 *
 * 座標系（stage 座標）: 原点は切符の左上。x は猫のコマ（正方形）の左端、y は 0 が「切符の上辺に立つ位置」で、負が上。
 * 猫は 3 層（x・y・s）に分けて動かす。x=横移動と不透明度、y=縦移動、s=つぶれ・回転。層ごとにイージングを変えられるので、
 * 放物線（横は等速・縦は減速→加速）やスカッシュ＆ストレッチが素直に書ける。
 */
import { SPRITE_FRAMES, type KotSprite } from '@shared/kot'

/** WAAPI の Keyframe（DOM の型に依存しないよう、ここで定義する） */
export type Keyframe = { offset?: number; easing?: string; [property: string]: string | number | null | undefined }

/** n コマ横並びのスプライトの background-position。KotSprite.tsx の framePosition と同じ式 */
export function framePosition(sprite: KotSprite, frame: number): string {
  const n = SPRITE_FRAMES[sprite]
  const f = Math.max(0, Math.min(n - 1, Math.round(frame)))
  return n > 1 ? `${(f / (n - 1)) * 100}% 0` : '0 0'
}

export const STAGE_SIZE = 80
export const STUB_W = 84
/** 切符が出きってから演出を始めるまでの間 */
export const START_DELAY = 100
/** 演出全体（開始待ち込み）の上限 */
export const MAX_TOTAL = 2600
/** 粒子が演出本体より後ろに伸びてよい量 */
export const PARTICLE_TAIL = 250
/** 各スプライトで、絵のいちばん下の行（256px のコット内）。足が切符の縁にぴったり乗るよう、余白ぶん下げるのに使う */
export const SPRITE_BOTTOM: Record<KotSprite, number> = {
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

/** 猫に付ける小物・光の種類（猫の層の中で、猫と一緒に傾き・つぶれる） */
export type PropKind =
  | 'santaHat'
  | 'gift'
  | 'snowCap'
  | 'mound'
  | 'fuzz'
  | 'bang'
  | 'snack'
  | 'suitcase'
  | 'passport'
  | 'stamp'
  | 'castle'
  | 'sunset'
  | 'aura'
  | 'shine'

/** 小物の動き。x/y は px、r は度、sx/sy は倍率、o は不透明度、p は shine の光の位置（%） */
export interface PV {
  x?: number
  y?: number
  r?: number
  sx?: number
  sy?: number
  o?: number
  p?: number
}

export interface PropSpec {
  kind: PropKind
  /** 基準点（コットのコマに対する割合 0〜1）。回転・拡縮はこの点を中心に行う */
  x: number
  y: number
  /** 絵の大きさ（コマに対する割合） */
  w: number
  h: number
  /** 絵のうち、基準点に合わせる位置（0〜1。既定は中心） */
  ax?: number
  ay?: number
  /** 猫より奥に描く */
  behind?: boolean
  /** aura / shine が写す猫のコマ */
  frame?: number
  keys: Key<PV>[]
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
  /** 小物・光。猫の層の中に置くので、猫のつぶれ・傾きに追従する */
  props?: PropSpec[]
}

export type ParticleKind =
  | 'dust'
  | 'paw'
  | 'paper'
  | 'spark'
  | 'z'
  | 'drop'
  | 'confetti'
  | 'line'
  | 'moon'
  | 'glow'
  | 'flake'
  | 'snow'
  | 'puff'
  | 'rays'
  | 'ring'
  | 'star'
  | 'crumb'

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
  /** 回転の初期値（度） */
  rot0?: number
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
export const LIN = 'linear'
export const EO = 'cubic-bezier(.2,.75,.3,1)'
export const EI = 'cubic-bezier(.55,0,.9,.55)'
export const EIO = 'cubic-bezier(.45,0,.25,1)'
export const BACK = 'cubic-bezier(.34,1.56,.64,1)'
export const RUSH = 'cubic-bezier(.6,0,.9,.5)'

export const k = <V>(t: number, v: V, e?: string): Key<V> => ({ t, v, e })

// ---------- キーフレーム変換 ----------
export function carry<V extends object>(keys: readonly Key<V>[], init: Required<V>): Key<Required<V>>[] {
  let cur: Required<V> = { ...init }
  return keys.map((key) => {
    cur = { ...cur, ...key.v }
    return { t: key.t, e: key.e, v: { ...cur } }
  })
}

export function pad<V>(keys: Key<V>[], total: number): Key<V>[] {
  if (keys.length === 0) return keys
  const out = [...keys]
  if (out[0].t > 0) out.unshift({ t: 0, v: out[0].v })
  const last = out[out.length - 1]
  if (last.t < total) out.push({ t: total, v: last.v })
  return out
}

export function toFrames<V>(keys: Key<V>[], total: number, make: (v: V) => Keyframe): Keyframe[] {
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
/** 小物のキーフレーム。shine だけは光の位置（background-position）も動かす */
export function propKeyframes(keys: readonly Key<PV>[], total: number, kind: PropKind): Keyframe[] {
  return toFrames(carry(keys, { x: 0, y: 0, r: 0, sx: 1, sy: 1, o: 1, p: 0 }), total, (v) => ({
    transform: `translate3d(${r2(v.x)}px,${r2(v.y)}px,0) rotate(${r2(v.r)}deg) scale(${r2(v.sx)},${r2(v.sy)})`,
    opacity: v.o,
    ...(kind === 'shine' ? { backgroundPosition: `${r2(v.p)}% 0` } : {}),
  }))
}

/** 小物の最後の状態（動き軽減の静止ポーズ用） */
export function propRest(keys: readonly Key<PV>[]): Required<PV> {
  const c = carry(keys, { x: 0, y: 0, r: 0, sx: 1, sy: 1, o: 1, p: 0 })
  return c.length > 0 ? c[c.length - 1].v : { x: 0, y: 0, r: 0, sx: 1, sy: 1, o: 1, p: 0 }
}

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
      transform: `translate3d(${r2(px - size / 2)}px,${r2(py - size / 2)}px,0) rotate(${r2((p.rot0 ?? 0) + (p.rot ?? 0) * u)}deg) scale(${r2(sc)})`,
      opacity: r2(o),
      easing: LIN,
    })
  }
  return out
}

export function r2(n: number): number {
  return Math.round(n * 100) / 100
}

// ---------- 小物 ----------
export function rng(seed: number): () => number {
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
export function loop(count: number, step: number, t0: number, t1: number, first = 0): [number, number][] {
  const out: [number, number][] = []
  let i = 0
  for (let t = t0; t < t1; t += step, i++) out.push([t, (first + i) % count])
  return out
}

export const COLOR = {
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

export interface B {
  D: number
  H: number
  L: number
  R: number
  sz: number
  w: number
  stub: number
}

export function mk(sprite: KotSprite, a: Partial<Omit<ActorSpec, 'sprite'>> & { frames: [number, number][] }, b: B, frame: number): ActorSpec {
  return {
    sprite,
    layer: a.layer ?? 'air',
    x: a.x ?? [],
    y: a.y ?? [],
    s: a.s ?? [],
    frames: a.frames,
    origin: a.origin ?? '50% 100%',
    rest: a.rest === undefined ? { x: b.H, frame } : a.rest,
    ...(a.props ? { props: a.props } : {}),
  }
}

// 共通部品: ぽんと現れる（スカッシュ＆ストレッチ）
export const popX = (H: number, t0 = 0): Key<XV>[] => [k(t0, { x: H, o: 0 }, LIN), k(t0 + 70, { x: H, o: 1 })]
export const popY = (t0 = 0): Key<YV>[] => [k(t0, { y: 8 }, EO), k(t0 + 130, { y: -14 }, EI), k(t0 + 260, { y: 0 })]
export const popS = (t0 = 0): Key<SV>[] => [
  k(t0, { sx: 0.5, sy: 0.5 }, EO),
  k(t0 + 130, { sx: 0.9, sy: 1.15 }, EIO),
  k(t0 + 260, { sx: 1.14, sy: 0.86 }, EO),
  k(t0 + 360, { sx: 1, sy: 1 }, EIO),
]

export function dust(x: number, t: number, dir: number, size = 14): ParticleSpec {
  return { kind: 'dust', x, y: -4, t, dur: 420, vx: 26 * dir, vy: -16, s0: 0.5, s1: 1.4, size: size - 3, peak: 0.6, fadeAt: 0.35 }
}

export const stars = (cx: number, cy: number, t: number, n: number, speed: number, colors: string[], seed: number, dur = 460): ParticleSpec[] => {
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

export const confetti = (cx: number, cy: number, t: number, n: number, colors: string[], seed: number, spread = 1): ParticleSpec[] => {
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

export const zs = (x: number, y: number, t0: number, n = 3, gap = 190, dur = 760): ParticleSpec[] =>
  Array.from({ length: n }, (_, i) => ({ kind: 'z' as const, x: x + i * 5, y: y - i * 3, t: t0 + i * gap, dur, vx: 8, vy: -26, s0: 0.6, s1: 1.15 + i * 0.1, size: 18, peak: 0.85, fadeAt: 0.45 }))

export const pawPrint = (x: number, y: number, t: number, vx: number, vy: number, rot: number): ParticleSpec => ({
  kind: 'paw', x, y, t, dur: 560, vx, vy, g: 140, rot, s0: 0.3, s1: 1, size: 18, color: COLOR.pad, fadeAt: 0.5,
})


export type Builder = (b: B) => { actors: ActorSpec[]; particles: ParticleSpec[] }

/** 小物を作る。keys は px / 度 / 倍率 / 不透明度 */
export const prop = (kind: PropKind, x: number, y: number, w: number, h: number, keys: Key<PV>[], more: Partial<Pick<PropSpec, 'ax' | 'ay' | 'behind' | 'frame'>> = {}): PropSpec => ({ kind, x, y, w, h, keys, ...more })

/** コマ内の位置（割合）を stage 座標に直す。粒子の発生位置を猫の部位に合わせるのに使う */
export function cellPoint(b: B, sprite: KotSprite, fx: number, fy: number, x = b.H): { x: number; y: number } {
  return { x: x + fx * b.sz, y: -b.sz + feetOf(sprite, b.sz) + fy * b.sz }
}
