export const CURRENCIES = ['JPY', 'EUR', 'CZK'] as const
export type Currency = (typeof CURRENCIES)[number]
export const FOREIGN_CURRENCIES = ['EUR', 'CZK'] as const
export type ForeignCurrency = (typeof FOREIGN_CURRENCIES)[number]

/** 通貨の小数桁数（最小単位への変換用）。JPYは0、EUR/CZKは2。 */
export function decimals(c: Currency): number {
  return c === 'JPY' ? 0 : 2
}

/** 最小単位の整数 → 表示用文字列（例: 12345 EUR → "123.45"） */
export function formatMinor(minor: number, c: Currency): string {
  const d = decimals(c)
  const sign = minor < 0 ? '-' : ''
  const abs = Math.abs(minor)
  if (d === 0) return sign + abs.toLocaleString('ja-JP')
  const intPart = Math.floor(abs / 100)
  const frac = String(abs % 100).padStart(2, '0')
  return `${sign}${intPart.toLocaleString('ja-JP')}.${frac}`
}

export const SYMBOL: Record<Currency, string> = { JPY: '¥', EUR: '€', CZK: 'Kč' }

export function formatMoney(minor: number, c: Currency): string {
  const s = formatMinor(minor, c)
  return c === 'CZK' ? `${s} Kč` : `${SYMBOL[c]}${s}`
}

export function formatJpy(n: number): string {
  return `${n < 0 ? '-' : ''}¥${Math.abs(n).toLocaleString('ja-JP')}`
}

/**
 * 入力文字列 → 最小単位の整数。不正なら null。
 * 浮動小数点を使わず文字列として解析する。
 */
export function parseMinor(input: string, c: Currency): number | null {
  const s = input.trim().replace(/,/g, '').replace(/[０-９．]/g, (ch) =>
    ch === '．' ? '.' : String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
  )
  const d = decimals(c)
  const re = d === 0 ? /^\d{1,12}$/ : /^\d{1,10}(\.\d{0,2})?$/
  if (!re.test(s)) return null
  if (d === 0) return Number(s)
  const [i, f = ''] = s.split('.')
  return Number(i) * 100 + Number(f.padEnd(2, '0'))
}

/** 最小単位の整数 → 入力欄用文字列（カンマなし） */
export function minorToInput(minor: number, c: Currency): string {
  if (decimals(c) === 0) return String(minor)
  const frac = String(minor % 100).padStart(2, '0')
  return `${Math.floor(minor / 100)}.${frac}`
}

/** a*b/c を BigInt で厳密計算し、四捨五入（0.5は切り上げ）した整数を返す。a,b,c>=0, c>0 */
export function mulDivRound(a: number, b: number, c: number): number {
  const A = BigInt(a)
  const B = BigInt(b)
  const C = BigInt(c)
  return Number((2n * A * B + C) / (2n * C))
}

/** 暫定レート（円/1外貨単位）の文字列 → マイクロ単位の整数（例: "181.5" → 181500000）。不正なら null。 */
export function parseRateMicro(input: string): number | null {
  const s = input.trim().replace(/,/g, '')
  if (!/^\d{1,5}(\.\d{1,6})?$/.test(s)) return null
  const [i, f = ''] = s.split('.')
  const v = Number(i) * 1_000_000 + Number(f.padEnd(6, '0'))
  return v > 0 ? v : null
}

export function rateMicroToInput(micro: number): string {
  const i = Math.floor(micro / 1_000_000)
  const f = String(micro % 1_000_000).padStart(6, '0').replace(/0+$/, '')
  return f ? `${i}.${f}` : String(i)
}

/** 表示用: 円/外貨1単位（小数2桁） */
export function formatRate(num: number, den: number): string {
  // num円 / (den最小単位/100) → 小数2桁
  const v = mulDivRound(num, 10000, den) // 1/100円単位
  return `${Math.floor(v / 100).toLocaleString('ja-JP')}.${String(v % 100).padStart(2, '0')}`
}
