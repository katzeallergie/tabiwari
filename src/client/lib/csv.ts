import { STATUS_LABEL, type Summary } from '@shared/calc'
import { formatRate, minorToInput } from '@shared/money'
import type { AppState } from '@shared/types'

/** CSVセルのエスケープ。表計算ソフトで数式として解釈されないよう、先頭の = + - @ を無効化する。 */
function cell(v: string | number | null): string {
  if (v === null) return ''
  let s = String(v)
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function toCsv(rows: (string | number | null)[][]): string {
  // BOM付きUTF-8（Excelで文字化けしない）
  return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

export function expensesCsv(state: AppState, summary: Summary): string {
  const nameOf = (id: string) => state.members.find((m) => m.id === id)?.name ?? ''
  const ordered = [...state.members].sort((a, b) => a.sortOrder - b.sortOrder)
  const rows: (string | number | null)[][] = [
    ['支払い日', '内容', '支払者', '支払い方法', '通貨', '現地金額', '日本円換算額', '確定カード請求額', '負担割合', 'ステータス'],
  ]
  for (const { expense: e, conv } of summary.views) {
    const shareText = ordered.map((m) => `${m.name} ${e.shares[m.id] ?? 0}%`).join(' / ')
    rows.push([
      e.date,
      e.title || '名称未入力',
      nameOf(e.payerId),
      e.method === 'card' ? 'クレジットカード' : '現金',
      e.currency,
      minorToInput(e.amount, e.currency),
      conv.jpy,
      e.confirmedJpy,
      shareText,
      STATUS_LABEL[conv.status],
    ])
  }
  return toCsv(rows)
}

export function exchangesCsv(state: AppState): string {
  const nameOf = (id: string) => state.members.find((m) => m.id === id)?.name ?? ''
  const rows: (string | number | null)[][] = [
    ['両替日', '現金の所有者', '通貨', '支払った日本円', '受け取った外貨', '実質レート(円/外貨)', 'メモ'],
  ]
  for (const x of state.exchanges) {
    rows.push([x.date, nameOf(x.ownerId), x.currency, x.jpyPaid, minorToInput(x.foreignAmount, x.currency), formatRate(x.jpyPaid, x.foreignAmount).replace(/,/g, ''), x.memo])
  }
  return toCsv(rows)
}

export function downloadCsv(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
