/**
 * 旅行のフィナーレの「おかえり」の演出。左から駆け寄ってきて、ふたりの前でちょこんと座る。
 * 走る猫（run）と座る猫（idle）を、足元の位置でつなぐ。2 秒ほどで終わる。
 */
import { COLOR, EO, confetti, dust, k, loop, mk, popS, popY, stars, type Builder, type ParticleSpec } from './kotChoreoKit'

export const FINALE_ID = 'welcome'
export const FINALE_MS = 2000

const HOLD = 'steps(1,end)'
const ARRIVE = 800

export const FINALE_BUILD: Record<string, Builder> = {
  [FINALE_ID]: (b) => {
    const { D, H, L, sz } = b
    const stopX = H - 34
    const dusts: ParticleSpec[] = []
    for (let t = 140; t <= 640; t += 100) {
      const px = L + ((stopX - L) * (1 - Math.pow(1 - t / ARRIVE, 2))) + sz * 0.2
      if (px > -10 && px < b.w + 10) dusts.push(dust(px, t, -1))
    }
    return {
      actors: [
        mk(
          'run',
          {
            x: [k(0, { x: L, o: 1 }, EO), k(ARRIVE - 20, { x: stopX, o: 1 }, HOLD), k(ARRIVE, { x: stopX, o: 0 })],
            y: [k(0, { y: 0 })],
            s: [k(0, { r: 2 }, EO), k(ARRIVE - 20, { r: 0 })],
            frames: loop(8, 60, 0, ARRIVE),
            rest: null,
          },
          b,
          5,
        ),
        mk(
          'idle',
          {
            x: [k(0, { x: H, o: 0 }, HOLD), k(ARRIVE, { x: H, o: 1 }), k(D, { x: H })],
            y: [...popY(ARRIVE), k(D, { y: 0 })],
            s: [k(0, { sx: 1, sy: 1 }), ...popS(ARRIVE), k(D, { sx: 1, sy: 1 })],
            frames: [[0, 0], [ARRIVE + 330, 1], [ARRIVE + 560, 2], [ARRIVE + 700, 3]],
            rest: { x: H, frame: 3 },
          },
          b,
          3,
        ),
      ],
      particles: [
        ...dusts,
        dust(H + sz * 0.2, ARRIVE + 20, -1, 16),
        dust(H + sz * 0.8, ARRIVE + 20, 1, 16),
        ...confetti(H + sz * 0.5, -sz * 0.4, ARRIVE + 120, 26, [COLOR.rail, COLOR.ticket, COLOR.white, COLOR.ticket, COLOR.rail], 77, 1.3),
        ...stars(H + sz * 0.5, -sz * 0.7, ARRIVE + 420, 5, 60, [COLOR.ticket, COLOR.goldLight], 78),
      ],
    }
  },
}
