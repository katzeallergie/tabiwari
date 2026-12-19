import { useCallback, useEffect, useRef, useState } from 'react'
import { isKotId, type KotCollection } from '@shared/kot'
import { api } from './api'

/** 図鑑の発見状態（二人で共有）。開き直したときにすぐ見せられるよう、モジュールで持つ */
let cache: KotCollection | null = null

function normalize(c: KotCollection): KotCollection {
  return { found: c.found.filter((f) => isKotId(f.effectId) && Number.isFinite(f.count) && f.count > 0) }
}

export interface KotCollectionState {
  data: KotCollection | null
  /** 取得に失敗したときのメッセージ（直前のデータがあれば data も残る） */
  error: string | null
  loading: boolean
  reload: () => void
}

/**
 * GET /api/kot を、画面を開いたときと、アプリに戻ってきたとき（visibilitychange / focus）に取得する。
 * 参照するだけで、何も書き込まない。
 */
export function useKotCollection(): KotCollectionState {
  const [data, setData] = useState<KotCollection | null>(cache)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const seq = useRef(0)
  const alive = useRef(true)

  const load = useCallback(async () => {
    const mine = ++seq.current
    try {
      const raw = await api.get<KotCollection>('/api/kot')
      if (!alive.current || mine !== seq.current) return
      cache = normalize(raw)
      setData(cache)
      setError(null)
    } catch (e) {
      if (!alive.current || mine !== seq.current) return
      setError(e instanceof Error ? e.message : '読み込みに失敗しました')
    } finally {
      if (alive.current && mine === seq.current) setPending(false)
    }
  }, [])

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
    return () => {
      alive.current = false
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onFocus)
    }
  }, [load])

  const reload = useCallback(() => {
    setPending(true)
    void load()
  }, [load])

  return { data, error, loading: pending || (data === null && error === null), reload }
}
