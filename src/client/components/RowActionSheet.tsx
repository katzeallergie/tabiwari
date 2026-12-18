import { useState } from 'react'
import type { ReactNode } from 'react'
import { ErrorBox } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Sheet } from '@/components/ui/dialog'
import { formatMoney } from '@shared/money'
import type { Expense } from '@shared/types'
import { api, ApiError } from '@/lib/api'
import { useLoaded } from '@/lib/store'
import { deletedExpenseMessage, showToast } from '@/lib/toast'
import { formatDayLong } from '@/lib/utils'

export interface RowActionTarget {
  /** 削除後に畳む行の ID */
  id: string
  /** 削除成功時のトースト文言 */
  deletedMessage: string
  /** 表示タイトル（空なら「名称なし」） */
  title: string
  /** 金額・日付・支払者などの要約 */
  summary: ReactNode
  /** DELETE 先（?v=version 付き） */
  deletePath: string
  onEdit: () => void
}

/**
 * 長押しで開く、行の削除/編集アクションシート。長押し+このシートが削除の確認を兼ねる。
 * 常にマウントしておき、target が null の間は閉じる。閉じるアニメ中も内容を保てるよう最後の target を覚える。
 * 削除成功時は閉じて onDeleted を呼ぶ（行を畳んでから refresh するのは親の役目）。
 */
export function RowActionSheet({
  target,
  onClose,
  onDeleted,
}: {
  target: RowActionTarget | null
  onClose: () => void
  onDeleted: (id: string) => void
}) {
  const { refresh } = useLoaded()
  const [shown, setShown] = useState<RowActionTarget | null>(target)
  const [busy, setBusy] = useState<boolean>(false)
  const [error, setError] = useState<{ message: string; conflict: boolean } | null>(null)

  // 新しい target が来たら表示内容を差し替えて状態を戻す（閉じるときは直前の内容を残す）
  if (target && target !== shown) {
    setShown(target)
    setBusy(false)
    setError(null)
  }
  if (!shown) return null

  async function remove(t: RowActionTarget): Promise<void> {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await api.del(t.deletePath)
      showToast(t.deletedMessage)
      onDeleted(t.id)
    } catch (e) {
      const err = e instanceof ApiError ? e : null
      setError({ message: err?.message ?? '削除できませんでした。もう一度試してください', conflict: err?.code === 'CONFLICT' })
      setBusy(false)
    }
  }

  const footer = (
    <div className="space-y-2">
      <Button variant="destructive" size="lg" className="w-full" disabled={busy} onClick={() => void remove(shown)}>
        {busy ? '削除中…' : '削除する'}
      </Button>
      <Button variant="outline" size="lg" className="w-full" disabled={busy} onClick={shown.onEdit}>
        編集する
      </Button>
    </div>
  )

  return (
    <Sheet open={target !== null} onOpenChange={(o) => !o && !busy && onClose()} title={shown.title || '名称なし'} footer={footer}>
      <div className="space-y-3">
        <div className="space-y-1">{shown.summary}</div>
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
    id: e.id,
    deletedMessage: deletedExpenseMessage(e.title),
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
