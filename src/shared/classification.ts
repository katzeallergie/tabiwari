/** 分類（エリア・カテゴリ・タグ）の共有ルール。サーバーとクライアントで同じ判定を使う。 */

/** カテゴリの自動割り当て色（画面間で統一するため、ここだけに定義する） */
export const CATEGORY_PALETTE = [
  '#0f5a4b',
  '#b4432c',
  '#d99a00',
  '#2f6fa3',
  '#7a4fa0',
  '#c2569a',
  '#4b8f3a',
  '#8a6a4a',
  '#3f9aa0',
  '#6b7280',
] as const

/** 名称の重複判定用キー: 前後空白除去・全角半角(NFKC)・大文字小文字を無視 */
export function nameKey(name: string): string {
  return name.normalize('NFKC').trim().toLowerCase()
}

/** 未使用のパレット色を優先し、全部使われていれば最も使用数の少ない色（同数ならパレット順） */
export function pickCategoryColor(used: string[]): string {
  const count = new Map<string, number>()
  for (const c of used) count.set(c.toLowerCase(), (count.get(c.toLowerCase()) ?? 0) + 1)
  let best: string = CATEGORY_PALETTE[0]
  let bestN = Infinity
  for (const c of CATEGORY_PALETTE) {
    const n = count.get(c) ?? 0
    if (n < bestN) {
      best = c
      bestN = n
    }
  }
  return best
}

/** 共通・移動の既定名 */
export const COMMON_AREA_NAME = '共通・移動'
export const COMMON_AREA_FLAG = '🌍'
