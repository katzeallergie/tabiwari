import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** 支払い方法の表示名。ウォレット払いはウォレット名を出す。 */
export function methodLabel(
  e: { method: 'card' | 'cash' | 'wallet'; walletId: string | null },
  wallets: { id: string; name: string }[],
): string {
  if (e.method === 'card') return 'カード'
  if (e.method === 'cash') return '現金'
  return wallets.find((w) => w.id === e.walletId)?.name ?? 'ウォレット'
}

/** 端末の現地日付 YYYY-MM-DD（タイムゾーン変換を行わない） */
export function localDateString(d = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** YYYY-MM-DD → 「12月13日（日）」 */
export function formatDayLong(s: string): string {
  const [y, m, d] = s.split('-').map(Number)
  const wd = ['日', '月', '火', '水', '木', '金', '土'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
  return `${m}月${d}日（${wd}）`
}

/** YYYY-MM-DD → 「6/1(月)」。Dateのタイムゾーン変換を避けるため UTC で曜日だけ求める */
export function formatDay(s: string): string {
  const [y, m, d] = s.split('-').map(Number)
  const wd = ['日', '月', '火', '水', '木', '金', '土'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
  return `${m}/${d}(${wd})`
}
