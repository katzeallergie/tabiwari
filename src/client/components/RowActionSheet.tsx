import { useState } from 'react'
import type { ReactNode } from 'react'
import { ErrorBox } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Sheet } from '@/components/ui/dialog'
import { formatMoney } from '@shared/money'
import type { Expense } from '@shared/types'
import { api, ApiError } from '@/lib/api'
import { useLoaded } from '@/lib/store'
import { formatDayLong } from '@/lib/utils'

export interface RowActionTarget {
  /** 表示タイトル（空なら「名称なし」） */
  title: string
  /** 金額・日付・支払者などの要約 */
  summary: ReactNode
  /** DELETE 先（?v=version 付き） */
  deletePath: string
  onEdit: () => void
}

/** 長押しで開く、行の削除/編集アクションシート。長押し+このシートが削除の確認を兼ねる。 */
export function RowActionSheet({ target, onClose }: { target: RowActionTarget; onClose: () => void }) {
  const { refresh } = useLoaded()
  const [busy, setBusy] = useState<boolean>(false)
  const [error, setError] = useState<{ message: string; conflict: boolean } | null>(null)

  async function remove(): Promise<void> {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await api.del(target.deletePath)
      await refresh()
      onClose()
    } catch (e) {
      const err = e instanceof ApiError ? e : null
      setError({ message: err?.message ?? '削除できませんでした。もう一度試してください', conflict: err?.code === 'CONFLICT' })
      setBusy(false)
    }
  }

  const footer = (
    <div className="space-y-2">
      <Button variant="destructive" size="lg" className="w-full" disabled={busy} onClick={() => void remove()}>
        {busy ? '削除中…' : '削除する'}
      </Button>
      <Button variant="outline" size="lg" className="w-full" disabled={busy} onClick={target.onEdit}>
        編集する
      </Button>
    </div>
  )

  return (
    <Sheet open onOpenChange={(o) => !o && !busy && onClose()} title={target.title || '名称なし'} footer={footer}>
      <div className="space-y-3">
        <div className="space-y-1">{target.summary}</div>
        {error && (
          <div>
            <ErrorBox message={error.message} />
            {error.conflict && (
              <Button variant="outline" className="mt-2 w-full" onClick={() => void refresh().then(onClose)}>
                最新の内容を読み込む
              </Button>
            )}
          </div>
        )}
      </div>
    </Sheet>
  )
}

/** 支出行用のシート内容。金額 / 日付 / 支払者・方法を並べる */
export function expenseTarget(e: Expense, payerName: string, method: string, onEdit: () => void): RowActionTarget {
  return {
    title: e.title,
    summary: (
      <>
        <p className="font-num text-2xl font-bold tabular-nums">{formatMoney(e.amount, e.currency)}</p>
        <p className="text-[13px] text-muted">
          <span className="font-num tabular-nums">{formatDayLong(e.date)}</span>・{payerName}・{method}
        </p>
      </>
    ),
    deletePath: `/api/expenses/${e.id}?v=${e.version}`,
    onEdit,
  }
}
