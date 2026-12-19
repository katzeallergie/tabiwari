/**
 * シャッフルバッグ: 全部を一度ずつ出し切ってから、また混ぜ直す。
 * 「コットと遊ぶ」で、全種類が 24 回のタップ以内に必ず現れるようにする。
 * 混ぜ直しの直後に、直前と同じものが続けて出ないようにもする。
 */
export interface Bag {
  next: () => string
}

export function createBag(ids: readonly string[], rng: () => number = Math.random): Bag {
  let queue: string[] = []
  let last: string | null = null

  function refill(): void {
    const a = [...ids]
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.min(i, Math.floor(rng() * (i + 1)))
      ;[a[i], a[j]] = [a[j], a[i]]
    }
    // 先頭が直前と同じなら、後ろの要素と入れ替える
    if (a.length > 1 && a[0] === last) [a[0], a[a.length - 1]] = [a[a.length - 1], a[0]]
    queue = a
  }

  return {
    next() {
      if (queue.length === 0) refill()
      const id = queue.shift() as string
      last = id
      return id
    },
  }
}
