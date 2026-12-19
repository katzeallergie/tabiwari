/** 未確定の路線・旅のレシートで使う、画面側の小さな純粋関数（金額・方向の計算は shared/calc.ts に任せる） */

/**
 * いま入力した欄（current）の次に入力する欄を選ぶ。
 * 自分より後ろに残りがあればその先頭、なければ前にある欄の先頭。他に欄がなければ null。
 */
export function nextFocusTarget<T>(items: readonly T[], current: T): T | null {
  const i = items.indexOf(current)
  const others = items.filter((x) => x !== current)
  if (others.length === 0) return null
  if (i < 0) return others[0]
  return items.slice(i + 1).find((x) => x !== current) ?? others[0]
}

/** 猫が歩く距離（割合の差）から移動時間を決める。短い距離でも歩いて見える下限と、長くても待たせない上限を持つ */
export function walkDurationMs(from: number, to: number): number {
  const d = Math.abs(to - from)
  return Math.round(Math.min(1600, Math.max(640, d * 2200)))
}

/** 距離が長いときは走る */
export function usesRun(from: number, to: number): boolean {
  return Math.abs(to - from) > 0.5
}

/** 日付（YYYY-MM-DD）の最小と最大。空なら null */
export function dateRange(dates: readonly string[]): { from: string; to: string } | null {
  if (dates.length === 0) return null
  let from = dates[0]
  let to = dates[0]
  for (const d of dates) {
    if (d < from) from = d
    if (d > to) to = d
  }
  return { from, to }
}

/** 「2026.12.13」 */
function dotted(s: string): string {
  const [y, m, d] = s.split('-').map(Number)
  return `${y}.${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')}`
}

/** 同じ年なら終わりの年を省く。同じ日なら 1 日だけ */
export function formatReceiptRange(range: { from: string; to: string }): string {
  if (range.from === range.to) return dotted(range.from)
  const sameYear = range.from.slice(0, 4) === range.to.slice(0, 4)
  const end = dotted(range.to)
  return `${dotted(range.from)} – ${sameYear ? end.slice(5) : end}`
}
