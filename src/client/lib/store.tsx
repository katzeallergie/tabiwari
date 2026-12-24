import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { summarize, type Summary } from '@shared/calc'
import { remainingCount, shouldCelebrateCompletion } from '@shared/journey'
import type { Area, AppState, Category, Expense, Tag } from '@shared/types'
import { api, ApiError, classificationApi, UNAUTHORIZED_EVENT, type AreaCreate, type ClassifyRequest } from './api'
import { consumeOwnAction, emitCompletion } from './completion'
import { runKotBackfillOnce } from './kotBackfill'
import { prefs } from './prefs'
import { unsubscribeThisDevice } from './pushClient'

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
  /** 分類の操作。成功したらレスポンスで state を更新する（全再取得しない）。失敗時は ApiError を投げ、state は変えない */
  classification: ClassificationActions
}

export interface ClassificationActions {
  createArea: (input: AreaCreate) => Promise<Area>
  updateArea: (id: string, patch: { name?: string; flag?: string | null; note?: string | null }) => Promise<Area>
  setAreaArchived: (id: string, archived: boolean) => Promise<void>
  reorderAreas: (ids: string[]) => Promise<void>
  createCategory: (input: { name: string; emoji?: string | null; color?: string | null }) => Promise<Category>
  updateCategory: (id: string, patch: { name?: string; emoji?: string | null; color?: string }) => Promise<Category>
  setCategoryArchived: (id: string, archived: boolean) => Promise<void>
  reorderCategories: (ids: string[]) => Promise<void>
  createTag: (input: { name: string; emoji?: string | null }) => Promise<Tag>
  updateTag: (id: string, patch: { name?: string; emoji?: string | null }) => Promise<Tag>
  setTagArchived: (id: string, archived: boolean) => Promise<void>
  reorderTags: (ids: string[]) => Promise<void>
  /** 一括分類。更新後の支出を返し、state にも反映する（version が上がる） */
  classify: (req: ClassifyRequest) => Promise<Expense[]>
}

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  return list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item]
}

const Ctx = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<Auth>('checking')
  const [state, setState] = useState<AppState | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [viewerId, setViewerId] = useState<string | null>(() => prefs.getViewer())

  // 直前に取得できた未確定の残数（初回は null）と、最新の取得の通し番号
  const prevRemaining = useRef<number | null>(null)
  const fetchSeq = useRef(0)

  const fetchState = useCallback(async () => {
    const seq = ++fetchSeq.current
    try {
      const s = await api.get<AppState>('/api/state')
      // 後から始まった取得があるなら、古い結果は捨てる（印の消費と残数の比較を最新の取得に揃える）
      if (seq !== fetchSeq.current) return
      // 「すべて確定しました」: 自分の操作で残数が正からゼロになったときだけ
      const nextRemaining = remainingCount(summarize(s).counts)
      const ownAction = consumeOwnAction()
      const celebrate = shouldCelebrateCompletion({
        prevRemaining: prevRemaining.current,
        nextRemaining,
        ownAction,
        fetchOk: true,
        expenseCount: s.expenses.length,
      })
      prevRemaining.current = nextRemaining
      setState(s)
      setLoadError(null)
      setAuth('in')
      if (celebrate) emitCompletion()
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

  // 既存の支出へのコット割り当て。認証済みで state が読めたら、1 セッションに 1 回だけ静かに頼む
  const hasState = state !== null
  useEffect(() => {
    if (auth === 'in' && hasState) void runKotBackfillOnce()
  }, [auth, hasState])

  const setViewer = useCallback((id: string) => {
    prefs.setViewer(id)
    setViewerId(id)
  }, [])

  const logout = useCallback(async () => {
    try {
      // セッションが有効なうちに、この端末の通知の購読を解除する（ログアウト後に通知が届き続けないように）
      await unsubscribeThisDevice().catch(() => undefined)
      await api.post('/api/logout')
    } finally {
      prevRemaining.current = null
      setState(null)
      setAuth('out')
    }
  }, [])

  const classification = useMemo<ClassificationActions>(() => {
    const patch = (f: (s: AppState) => AppState) => setState((s) => (s ? f(s) : s))
    const reorder = async (call: () => Promise<unknown>) => {
      await call()
      await fetchState()
    }
    return {
      createArea: async (input) => {
        const a = await classificationApi.createArea(crypto.randomUUID(), input)
        patch((s) => ({ ...s, areas: upsert(s.areas, a) }))
        return a
      },
      updateArea: async (id, p) => {
        const a = await classificationApi.updateArea(id, p)
        patch((s) => ({ ...s, areas: upsert(s.areas, a) }))
        return a
      },
      // 国のアーカイブは都市にも波及するので、取得し直す
      setAreaArchived: (id, archived) => reorder(() => classificationApi.setAreaArchived(id, archived)),
      reorderAreas: (ids) => reorder(() => classificationApi.reorderAreas(ids)),
      createCategory: async (input) => {
        const c = await classificationApi.createCategory(crypto.randomUUID(), input)
        patch((s) => ({ ...s, categories: upsert(s.categories, c) }))
        return c
      },
      updateCategory: async (id, p) => {
        const c = await classificationApi.updateCategory(id, p)
        patch((s) => ({ ...s, categories: upsert(s.categories, c) }))
        return c
      },
      setCategoryArchived: async (id, archived) => {
        const c = await classificationApi.setCategoryArchived(id, archived)
        patch((s) => ({ ...s, categories: upsert(s.categories, c) }))
      },
      reorderCategories: (ids) => reorder(() => classificationApi.reorderCategories(ids)),
      createTag: async (input) => {
        const tg = await classificationApi.createTag(crypto.randomUUID(), input)
        patch((s) => ({ ...s, tags: upsert(s.tags, tg) }))
        return tg
      },
      updateTag: async (id, p) => {
        const tg = await classificationApi.updateTag(id, p)
        patch((s) => ({ ...s, tags: upsert(s.tags, tg) }))
        return tg
      },
      setTagArchived: async (id, archived) => {
        const tg = await classificationApi.setTagArchived(id, archived)
        patch((s) => ({ ...s, tags: upsert(s.tags, tg) }))
      },
      reorderTags: (ids) => reorder(() => classificationApi.reorderTags(ids)),
      classify: async (req) => {
        const { expenses } = await classificationApi.classify(req)
        // タグの last_used_at も変わるので、タグは取得し直す。支出はレスポンスで置き換える
        patch((s) => ({ ...s, expenses: expenses.reduce((acc, e) => upsert(acc, e), s.expenses) }))
        if (req.addTagIds?.length) await fetchState()
        return expenses
      },
    }
  }, [fetchState])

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
    classification,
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
