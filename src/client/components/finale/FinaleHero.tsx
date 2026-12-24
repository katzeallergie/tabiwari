import { useCallback, useEffect, useState } from 'react'
import { RotateCcw, SkipForward } from 'lucide-react'
import { feetOf, FINALE_ID, STUB_W } from '@/lib/kotChoreo'
import { KotSprite, preloadSprite } from '../KotSprite'
import { KotStage } from '../KotStage'
import { KotTicket } from '../KotTicket'

const SIZE = 80
export const WELCOME = 'おかえり。ふたりとも、ずっと待ってたよ。'

/**
 * フィナーレの最初の切符。コットが駆け寄ってきて、座ってふたりを見上げる。
 * 動き軽減・「コット演出オフ」のときは、座ったコットを静止して置く。画面を開くたびに再生し、「もう一度」でも見られる。
 */
export function FinaleHero({ animate, reduced }: { animate: boolean; reduced: boolean }) {
  const canPlay = animate && !reduced
  const [run, setRun] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)

  const start = useCallback(() => {
    setPlaying(true)
    setRun((n) => n + 1)
  }, [])

  useEffect(() => {
    let alive = true
    void Promise.all([preloadSprite('run'), preloadSprite('idle')]).then(() => {
      if (!alive) return
      setReady(true)
      if (canPlay) start()
    })
    return () => {
      alive = false
    }
  }, [canPlay, start])

  const still = !playing
  return (
    <section aria-label="おかえり" className="kot-host -mx-4 pt-[100px]">
      <div className="mx-auto max-w-md px-4">
        <div className="finale-bundle">
          <KotTicket
            motion="in"
            stage={
              <>
                {playing && canPlay && <KotStage key={run} effectId={FINALE_ID} reduced={false} size={SIZE} onDone={() => setPlaying(false)} />}
                {/* 再生が終わったあとと、静止のとき: 座ったコットを置く */}
                {still && ready && <StillCat />}
              </>
            }
          >
            <p className="text-[13px] font-semibold tracking-wide text-rail">RETURN TICKET</p>
            <p className="mt-0.5 text-[18px] font-bold leading-snug [word-break:keep-all]">
              おかえり。
              <wbr />
              ふたりとも、
              <wbr />
              ずっと待ってたよ。
            </p>
          </KotTicket>
        </div>
        {canPlay && ready && (
          <div className="mt-3 flex justify-end">
            {playing ? (
              <button type="button" onClick={() => setPlaying(false)} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-rail active:bg-rail-soft">
                <SkipForward className="h-4 w-4" aria-hidden />
                スキップ
              </button>
            ) : (
              <button type="button" onClick={start} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-rail active:bg-rail-soft">
                <RotateCcw className="h-4 w-4" aria-hidden />
                もう一度見る
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

/** 座ったコット（idle の最後のコマ）。切符の半券の上に、足を縁に乗せて置く */
function StillCat() {
  return (
    <div className="kot-stage" aria-hidden>
      <div style={{ position: 'absolute', right: STUB_W / 2 - SIZE / 2, top: -(SIZE - feetOf('idle', SIZE)), width: SIZE, height: SIZE }}>
        <KotSprite sprite="idle" frame={3} size={SIZE} />
      </div>
    </div>
  )
}
