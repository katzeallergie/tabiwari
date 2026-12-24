import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import {
  feetOf,
  RISE_PAD,
  START_DELAY,
  STAGE_SIZE,
  STUB_W,
  frameKeyframes,
  isFront,
  particleKeyframes,
  planFor,
  propKeyframes,
  propRest,
  restPoses,
  sKeyframes,
  xKeyframes,
  yKeyframes,
  type ActorSpec,
  type ParticleSpec,
  type Plan,
  type PropSpec,
} from '@/lib/kotChoreo'
import { PropArt } from './KotProps'
import { spriteStyle } from './KotSprite'
import '../kot.css'

interface Props {
  /** 演出 id（図鑑の 24 種または 'cheer'） */
  effectId: string
  /** 動き軽減: 静止ポーズを演出の長さだけ見せる */
  reduced: boolean
  /** 演出が終わったとき */
  onDone?: () => void
  size?: number
}

/**
 * 切符（または図鑑のステージ）の上で、コットと粒子を再生する。
 * 親の `position: relative` な箱いっぱいに広がり、切符の左上を原点に配置する。
 * アニメーションは WAAPI だけで動かし、アンマウント時に全部 cancel する（DOM もタイマーも残さない）。
 */
export function KotStage({ effectId, reduced, onDone, size = STAGE_SIZE }: Props) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [plan, setPlan] = useState<Plan | null>(null)
  const [gone, setGone] = useState(false)
  const doneRef = useRef(onDone)
  useLayoutEffect(() => {
    doneRef.current = onDone
  })

  // 切符の幅を測って振り付けを決める
  useLayoutEffect(() => {
    const w = rootRef.current?.offsetWidth ?? 0
    // 外部（DOM の実測）との同期
    setPlan(w > 0 ? planFor(effectId, { width: w, size, stub: STUB_W }) : null)
  }, [effectId, size])

  // 再生
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!plan || !root) return
    const timers: ReturnType<typeof setTimeout>[] = []
    const anims: Animation[] = []
    const finish = () => doneRef.current?.()

    if (reduced) {
      timers.push(
        setTimeout(() => {
          setGone(true)
          finish()
        }, plan.total),
      )
    } else {
      const opts = { duration: plan.total, delay: START_DELAY, fill: 'both' as const, easing: 'linear' }
      const run = (el: Element | null, frames: Keyframe[]) => {
        if (!el || typeof el.animate !== 'function') return
        try {
          anims.push(el.animate(frames, opts))
        } catch {
          /* 演出は付加機能。動かせなければ静止のまま */
        }
      }
      plan.actors.forEach((a, i) => {
        const home = a.rest?.x ?? 0
        run(root.querySelector(`[data-x="${i}"]`), xKeyframes(a.x, plan.total, home))
        run(root.querySelector(`[data-y="${i}"]`), yKeyframes(a.y, plan.total))
        run(root.querySelector(`[data-s="${i}"]`), sKeyframes(a.s, plan.total))
        run(root.querySelector(`[data-f="${i}"]`), frameKeyframes(a.sprite, a.frames, plan.total))
        a.props?.forEach((pr, j) => run(root.querySelector(`[data-a="${i}-${j}"]`), propKeyframes(pr.keys, plan.total, pr.kind)))
      })
      plan.particles.forEach((p, i) => {
        const el = root.querySelector(`[data-p="${i}"]`)
        if (!el || typeof el.animate !== 'function') return
        try {
          anims.push(el.animate(particleKeyframes(p), { duration: p.dur, delay: START_DELAY + p.t, fill: 'both', easing: 'linear' }))
        } catch {
          /* 同上 */
        }
      })
      timers.push(setTimeout(finish, plan.total + START_DELAY + 30))
    }
    return () => {
      timers.forEach(clearTimeout)
      anims.forEach((a) => {
        try {
          a.cancel()
        } catch {
          /* すでに破棄済み */
        }
      })
    }
  }, [plan, reduced])

  const back = plan ? plan.particles.map((p, i) => ({ p, i })).filter(({ p }) => !isFront(p)) : []
  const front = plan ? plan.particles.map((p, i) => ({ p, i })).filter(({ p }) => isFront(p)) : []
  const actors = plan ? plan.actors.map((a, i) => ({ a, i })) : []

  return (
    <div ref={rootRef} className="kot-stage" aria-hidden>
      {plan && !gone && !reduced && (
        <>
          <div className="kot-layer" style={{ top: 0, height: 0 }}>
            {back.map(({ p, i }) => (
              <Particle key={i} p={p} i={i} />
            ))}
            {actors
              .filter(({ a }) => a.layer === 'air')
              .map(({ a, i }) => (
                <Actor key={i} a={a} i={i} size={size} />
              ))}
          </div>
          <div className="kot-layer" style={{ top: -(size + RISE_PAD), height: size + RISE_PAD, overflow: 'hidden' }}>
            <div className="kot-origin" style={{ top: size + RISE_PAD }}>
              {actors
                .filter(({ a }) => a.layer === 'rise')
                .map(({ a, i }) => (
                  <Actor key={i} a={a} i={i} size={size} />
                ))}
            </div>
          </div>
          <div className="kot-layer" style={{ top: 0, height: 0 }}>
            {front.map(({ p, i }) => (
              <Particle key={i} p={p} i={i} />
            ))}
          </div>
          <div className="kot-layer" style={{ left: 'auto', width: STUB_W, top: 0, bottom: 0, overflow: 'hidden', borderRadius: '0 14px 14px 0' }}>
            <div className="kot-origin" style={{ top: 'auto', bottom: 0 }}>
              {actors
                .filter(({ a }) => a.layer === 'stub')
                .map(({ a, i }) => (
                  <Actor key={i} a={a} i={i} size={size} />
                ))}
            </div>
          </div>
        </>
      )}
      {plan && !gone && reduced && <StaticPose plan={plan} size={size} />}
    </div>
  )
}

function Actor({ a, i, size }: { a: ActorSpec; i: number; size: number }) {
  const props = a.props ?? []
  return (
    <div className="kot-x" data-x={i} style={{ width: size, height: size, top: -(size - feetOf(a.sprite, size)) }}>
      <div className="kot-y" data-y={i}>
        <div className="kot-s" data-s={i} style={{ transformOrigin: a.origin }}>
          {props.map((pr, j) => (pr.behind ? <Prop key={j} pr={pr} id={`${i}-${j}`} a={a} size={size} /> : null))}
          <span className="kot-sprite" data-f={i} style={spriteStyle(a.sprite, a.frames[0]?.[1] ?? 0, size)} />
          {props.map((pr, j) => (pr.behind ? null : <Prop key={j} pr={pr} id={`${i}-${j}`} a={a} size={size} />))}
        </div>
      </div>
    </div>
  )
}

/** 小物。基準点（x, y）に 0 サイズの箱を置き、動き・回転・拡縮はその点を中心に行う。絵は箱から ax/ay の位置ぶんずらして置く */
function Prop({ pr, id, a, size, rest }: { pr: PropSpec; id: string; a: ActorSpec; size: number; rest?: boolean }) {
  const w = pr.w * size
  const h = pr.h * size
  const r = rest ? propRest(pr.keys) : null
  const outer: CSSProperties = { left: pr.x * size, top: pr.y * size }
  if (r) {
    outer.transform = `translate3d(${r.x}px,${r.y}px,0) rotate(${r.r}deg) scale(${r.sx},${r.sy})`
    outer.opacity = r.o
  }
  return (
    <span className="kot-prop" data-a={rest ? undefined : id} style={outer}>
      <span className="kot-prop-art" style={{ width: w, height: h, left: -(pr.ax ?? 0.5) * w, top: -(pr.ay ?? 0.5) * h }}>
        <PropArt kind={pr.kind} sprite={a.sprite} frame={pr.frame ?? 0} />
      </span>
    </span>
  )
}

/** 動き軽減: 動かさず、静止ポーズを置くだけ */
function StaticPose({ plan, size }: { plan: Plan; size: number }) {
  const poses = restPoses(plan)
  return (
    <>
      <div className="kot-layer" style={{ top: 0, height: 0 }}>
        {poses
          .filter((p) => p.layer === 'air')
          .map(({ actor, rest }, i) => (
            <div key={i} className="kot-x" style={{ width: size, height: size, top: -(size - feetOf(actor.sprite, size)), transform: `translate3d(${rest.x}px,0,0)` }}>
              <div className="kot-s" style={{ transformOrigin: actor.origin }}>
                {(actor.props ?? []).filter((pr) => pr.behind).map((pr, j) => <Prop key={j} pr={pr} id="" a={actor} size={size} rest />)}
                <span className="kot-sprite" style={spriteStyle(actor.sprite, rest.frame, size)} />
                {(actor.props ?? []).filter((pr) => !pr.behind).map((pr, j) => <Prop key={j} pr={pr} id="" a={actor} size={size} rest />)}
              </div>
            </div>
          ))}
      </div>
      <div className="kot-layer" style={{ left: 'auto', width: STUB_W, top: 0, bottom: 0, overflow: 'hidden', borderRadius: '0 14px 14px 0' }}>
        <div className="kot-origin" style={{ top: 'auto', bottom: 0 }}>
          {poses
            .filter((p) => p.layer === 'stub')
            .map(({ actor, rest }, i) => (
              <div key={i} className="kot-x" style={{ width: size, height: size, top: -(size - feetOf(actor.sprite, size)), transform: `translate3d(${rest.x}px,0,0)` }}>
                <div className="kot-s" style={{ transformOrigin: actor.origin, transform: `scale(${rest.sx ?? 1},${rest.sy ?? 1})` }}>
                  {(actor.props ?? []).filter((pr) => pr.behind).map((pr, j) => <Prop key={j} pr={pr} id="" a={actor} size={size} rest />)}
                  <span className="kot-sprite" style={spriteStyle(actor.sprite, rest.frame, size)} />
                  {(actor.props ?? []).filter((pr) => !pr.behind).map((pr, j) => <Prop key={j} pr={pr} id="" a={actor} size={size} rest />)}
                </div>
              </div>
            ))}
        </div>
      </div>
    </>
  )
}

function Particle({ p, i }: { p: ParticleSpec; i: number }) {
  const size = p.size ?? 12
  const style: CSSProperties = { width: size, height: size, ['--kot-c' as string]: p.color }
  if (p.kind === 'confetti' || p.kind === 'paper') {
    style.width = size * 0.75
    style.fontSize = size
  }
  if (p.kind === 'drop') style.width = size * 0.8
  if (p.kind === 'line') {
    style.height = 2
    style.width = size
  }
  if (p.kind === 'z') style.fontSize = size
  if (p.kind === 'ring') style.borderColor = p.color
  return (
    <span data-p={i} className={`kot-p kot-p-${p.kind}`} style={style}>
      {p.kind === 'paw' && (
        <svg viewBox="0 0 14 14" fill={p.color}>
          <ellipse cx="7" cy="9.6" rx="3.5" ry="2.9" />
          <circle cx="2.6" cy="5.7" r="1.5" />
          <circle cx="5.2" cy="2.8" r="1.5" />
          <circle cx="8.8" cy="2.8" r="1.5" />
          <circle cx="11.4" cy="5.7" r="1.5" />
        </svg>
      )}
      {p.kind === 'spark' && (
        <svg viewBox="0 0 14 14" fill={p.color}>
          <path d="M7 0C7.6 4.4 9.6 6.4 14 7C9.6 7.6 7.6 9.6 7 14C6.4 9.6 4.4 7.6 0 7C4.4 6.4 6.4 4.4 7 0Z" />
        </svg>
      )}
      {p.kind === 'moon' && (
        <svg viewBox="0 0 24 24" fill={p.color}>
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
      )}
      {p.kind === 'z' && 'z'}
      {p.kind === 'flake' && (
        <svg viewBox="0 0 16 16" fill="none" stroke={p.color ?? '#8EC4DA'} strokeWidth="1.5" strokeLinecap="round">
          <path d="M8 1v14M1.9 4.5l12.2 7M14.1 4.5l-12.2 7M8 3.4 6.4 2M8 3.4 9.6 2M8 12.6 6.4 14M8 12.6 9.6 14" />
        </svg>
      )}
      {p.kind === 'star' && (
        <svg viewBox="0 0 16 16" fill={p.color} stroke="#fff" strokeWidth=".7" strokeLinejoin="round">
          <path d="M8 .8 10 5.6 15.2 6 11.2 9.4 12.5 14.6 8 11.8 3.5 14.6 4.8 9.4.8 6 6 5.6Z" />
        </svg>
      )}
      {p.kind === 'rays' && (
        <svg viewBox="0 0 100 100">
          <defs>
            <radialGradient id={`kot-rays-${i}`}>
              <stop offset="0" stopColor={p.color ?? '#FFE28A'} stopOpacity=".95" />
              <stop offset="1" stopColor={p.color ?? '#FFE28A'} stopOpacity="0" />
            </radialGradient>
          </defs>
          {Array.from({ length: 12 }, (_, n) => {
            const a0 = (n / 12) * Math.PI * 2
            const a1 = a0 + Math.PI / 12
            return <path key={n} d={`M50 50 L${50 + Math.cos(a0) * 50} ${50 + Math.sin(a0) * 50} L${50 + Math.cos(a1) * 50} ${50 + Math.sin(a1) * 50}Z`} fill={`url(#kot-rays-${i})`} />
          })}
        </svg>
      )}
    </span>
  )
}
