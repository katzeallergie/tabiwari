import { useCallback, useEffect, useRef, useState } from 'react'
import { isKotId, type KotCollection } from '@shared/kot'
import { api } from './api'
import { KOT_CHANGED_EVENT } from './kotBackfill'
import { recipientOf } from './push'
import { useDeviceOwner } from './notifStore'
import { useStore } from './store'
import { withSeen } from './kotInfo'

/** 図鑑の発見状態（二人で共有）。開き直したときにすぐ見せられるよう、モジュールで持つ */
let cache: { memberId: string | null; data: KotCollection } | null = null

function normalize(c: KotCollection): KotCollection {
  return { found: c.found.filter((f) => isKotId(f.effectId) && Number.isFinite(f.count) && f.count > 0).map((f) => ({ ...f, firstSeen: f.firstSeen === true })) }
}

export interface KotCollectionState {
  data: KotCollection | null
  /** 取得に失敗したときのメッセージ（直前のデータがあれば data も残る） */
  error: string | null
  loading: boolean
  reload: () => void
  /** NEW を確認済みにする。サーバーに伝わったら表示も更新する。失敗しても黙って無視（再取得で戻る） */
  markSeen: (ids: string[]) => Promise<void>
}

/**
 * GET /api/kot を、画面を開いたときと、アプリに戻ってきたとき（visibilitychange / focus）に取得する。
 * 参照するだけで、何も書き込まない。
 */
export function useKotCollection(): KotCollectionState {
  const { state, viewerId } = useStore()
  const owner = useDeviceOwner()
  const memberId = recipientOf(owner, viewerId, state?.members.map((m) => m.id) ?? [])
  const [data, setData] = useState<KotCollection | null>(cache && cache.memberId === memberId ? cache.data : null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const seq = useRef(0)
  const alive = useRef(true)

  const load = useCallback(async () => {
    const mine = ++seq.current
    try {
      const raw = await api.get<KotCollection>(memberId ? `/api/kot?memberId=${encodeURIComponent(memberId)}` : '/api/kot')
      if (!alive.current || mine !== seq.current) return
      const next = normalize(raw)
      cache = { memberId, data: next }
      setData(next)
      setError(null)
    } catch (e) {
      if (!alive.current || mine !== seq.current) return
      setError(e instanceof Error ? e.message : '読み込みに失敗しました')
    } finally {
      if (alive.current && mine === seq.current) setPending(false)
    }
  }, [memberId])

  useEffect(() => {
    alive.current = true
    // 外部（API）との同期。setState は await の後でのみ呼ばれる
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load()
    }
    const onFocus = () => void load()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onFocus)
    window.addEventListener(KOT_CHANGED_EVENT, onFocus)
    return () => {
      alive.current = false
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener(KOT_CHANGED_EVENT, onFocus)
    }
  }, [load])

  const reload = useCallback(() => {
    setPending(true)
    void load()
  }, [load])

  const markSeen = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0 || !memberId) return
      try {
        await api.post('/api/kot/seen', { effectIds: ids, memberId })
      } catch {
        return
      }
      if (cache && cache.memberId === memberId) cache = { memberId, data: { found: withSeen(cache.data.found, ids) } }
      if (alive.current) setData((cur) => (cur ? { found: withSeen(cur.found, ids) } : cur))
    },
    [memberId],
  )

  return { data, error, loading: pending || (data === null && error === null), reload, markSeen }
}
