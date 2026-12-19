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
  restPoses,
  sKeyframes,
  xKeyframes,
  yKeyframes,
  type ActorSpec,
  type ParticleSpec,
  type Plan,
} from '@/lib/kotChoreo'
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
  return (
    <div className="kot-x" data-x={i} style={{ width: size, height: size, top: -(size - feetOf(a.sprite, size)) }}>
      <div className="kot-y" data-y={i}>
        <div className="kot-s" data-s={i} style={{ transformOrigin: a.origin }}>
          <span className="kot-sprite" data-f={i} style={spriteStyle(a.sprite, a.frames[0]?.[1] ?? 0, size)} />
        </div>
      </div>
    </div>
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
                <span className="kot-sprite" style={spriteStyle(actor.sprite, rest.frame, size)} />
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
                  <span className="kot-sprite" style={spriteStyle(actor.sprite, rest.frame, size)} />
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
    </span>
  )
}
