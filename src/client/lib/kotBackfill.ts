import { api } from './api'

const KEY = 'tabiwari.kotBackfill'
export const KOT_CHANGED_EVENT = 'tabiwari:kot-changed'

function done(): boolean {
  try {
    return sessionStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

/**
 * 既存の支出へのコットの割り当てを、1 セッションに 1 回だけ静かに頼む。
 * 失敗しても何も出さない（印を付けないので次の起動でやり直す）。新しく割り当てられたら図鑑の再取得を促す。
 */
let inflight = false

export async function runKotBackfillOnce(): Promise<void> {
  if (inflight || done()) return
  inflight = true
  try {
    const r = await api.post<{ assigned?: number }>('/api/kot/backfill')
    try {
      sessionStorage.setItem(KEY, '1')
    } catch {
      /* 保存できなくても動作は続ける */
    }
    if ((r.assigned ?? 0) > 0) window.dispatchEvent(new Event(KOT_CHANGED_EVENT))
  } catch {
    /* 静かに失敗。次回起動で再試行 */
  } finally {
    inflight = false
  }
}
