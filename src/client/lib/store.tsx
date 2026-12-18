import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { summarize, type Summary } from '@shared/calc'
import type { AppState } from '@shared/types'
import { api, ApiError, UNAUTHORIZED_EVENT } from './api'
import { prefs } from './prefs'

type Auth = 'checking' | 'out' | 'in'

interface Store {
  auth: Auth
  state: AppState | null
  summary: Summary | null
  loading: boolean
  loadError: string | null
  viewerId: string | null
  setViewer: (id: string) => void
  refresh: () => Promise<void>
  onLoggedIn: () => void
  logout: () => Promise<void>
  nameOf: (id: string) => string
}

const Ctx = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<Auth>('checking')
  const [state, setState] = useState<AppState | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [viewerId, setViewerId] = useState<string | null>(() => prefs.getViewer())

  const fetchState = useCallback(async () => {
    try {
      const s = await api.get<AppState>('/api/state')
      setState(s)
      setLoadError(null)
      setAuth('in')
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setAuth('out')
      else setLoadError(e instanceof Error ? e.message : '読み込みに失敗しました')
    } finally {
      setLoading(false)
    }
  }, [])

  const refresh = useCallback(async () => {
    setLoading(true)
    await fetchState()
  }, [fetchState])

  // 起動時: セッションがあればそのままデータ取得
  useEffect(() => {
    // 外部（API）との同期。setState は await の後でのみ呼ばれる
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchState()
  }, [fetchState])

  useEffect(() => {
    const onUnauth = () => setAuth('out')
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauth)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauth)
  }, [])

  // アプリ復帰・オンライン復帰時に再取得
  useEffect(() => {
    if (auth !== 'in') return
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    const onOnline = () => void refresh()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    window.addEventListener('focus', onOnline)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('focus', onOnline)
    }
  }, [auth, refresh])

  const setViewer = useCallback((id: string) => {
    prefs.setViewer(id)
    setViewerId(id)
  }, [])

  const logout = useCallback(async () => {
    try {
      await api.post('/api/logout')
    } finally {
      setState(null)
      setAuth('out')
    }
  }, [])

  const summary = useMemo(() => (state ? summarize(state) : null), [state])
  const nameOf = useCallback(
    (id: string) => state?.members.find((m) => m.id === id)?.name ?? '不明',
    [state],
  )

  // 保存済みの閲覧者が存在しないメンバーなら無効にする
  const validViewer = state && viewerId && state.members.some((m) => m.id === viewerId) ? viewerId : null

  const value: Store = {
    auth,
    state,
    summary,
    loading,
    loadError,
    viewerId: validViewer,
    setViewer,
    refresh,
    onLoggedIn: () => void refresh(),
    logout,
    nameOf,
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore(): Store {
  const v = useContext(Ctx)
  if (!v) throw new Error('StoreProvider がありません')
  return v
}

/** データ読み込み済みの画面で使う。state と viewer が必ずある。 */
export function useLoaded() {
  const s = useStore()
  if (!s.state || !s.summary || !s.viewerId) throw new Error('データが未読み込みです')
  return { ...s, state: s.state, summary: s.summary, viewerId: s.viewerId }
}
