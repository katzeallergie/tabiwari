/** 一括編集・連続分類を開く前の画面（戻る先）を覚える。編集画面や分類画面どうしの行き来では更新しない */

const inClassify = (p: string) => p === '/classify' || p.startsWith('/classify/')
const inEdit = (p: string) => p.startsWith('/expense')

/** loc に移動したときの新しい戻る先 */
export function nextOrigin(origin: string, prev: string | null, loc: string): string {
  if (!inClassify(loc) || prev === null) return origin
  if (inClassify(prev) || inEdit(prev)) return origin
  return prev
}

let origin = '/'
let current: string | null = null

/** App のルート変更ごとに呼ぶ */
export function noteLocation(loc: string): void {
  if (loc === current) return
  origin = nextOrigin(origin, current, loc)
  current = loc
}

export function classifyOrigin(): string {
  return origin
}
