import { useEffect, useLayoutEffect, useRef } from 'react'
import { Route, Router, Switch, useLocation } from 'wouter'
import { useHashLocation } from 'wouter/use-hash-location'
import { ErrorBox, Spinner } from '@/components/common'
import { BottomNav } from '@/components/Nav'
import { PushBootstrap } from '@/components/PushBootstrap'
import { ToastHost } from '@/components/Toast'
import { noteLocation } from '@/lib/navOrigin'
import { useStore } from '@/lib/store'
import { ClassifyPage } from '@/pages/Classify'
import { ClassifyFlowPage } from '@/pages/ClassifyFlow'
import { ExchangesPage } from '@/pages/Exchanges'
import { ExpenseFormPage } from '@/pages/ExpenseForm'
import { LoginPage, ViewerPicker } from '@/pages/Gate'
import { FinalePage } from '@/pages/Finale'
import { HomePage } from '@/pages/Home'
import { KotPage } from '@/pages/Kot'
import { ManagePage } from '@/pages/Manage'
import { NotificationsPage } from '@/pages/Notifications'
import { PendingPage } from '@/pages/Pending'
import { ReportPage } from '@/pages/Report'
import { SettingsPage } from '@/pages/Settings'

export function App() {
  const { auth, state, summary, viewerId, loadError, refresh } = useStore()

  if (auth === 'out') return <LoginPage />
  if (!state || !summary) {
    return (
      <main className="mx-auto max-w-md p-6">
        {loadError ? <ErrorBox message={loadError} onRetry={() => void refresh()} /> : <Spinner />}
      </main>
    )
  }
  if (!viewerId) return <ViewerPicker />

  const pendingCount = summary.counts.provisional + summary.counts.pending

  return (
    <Router hook={useHashLocation}>
      <ScrollManager />
      <ToastHost />
      <PushBootstrap />
      <Switch>
        <Route path="/expense/new">
          <ExpenseFormPage />
        </Route>
        <Route path="/expense/:id">{(p) => <ExpenseFormPage id={p.id} />}</Route>
        <Route path="/classify/flow" component={ClassifyFlowPage} />
        <Route path="/classify" component={ClassifyPage} />
        <Route path="/kot" component={KotPage} />
        <Route path="/finale" component={FinalePage} />
        <Route path="/manage" component={ManagePage} />
        <Route path="/notifications" component={NotificationsPage} />
        <Route>
          <Shell pendingCount={pendingCount} />
        </Route>
      </Switch>
    </Router>
  )
}

function Shell({ pendingCount }: { pendingCount: number }) {
  return (
    <>
      <Switch>
        <Route path="/" component={HomePage} />
        <Route path="/report" component={ReportPage} />
        <Route path="/exchanges" component={ExchangesPage} />
        <Route path="/pending" component={PendingPage} />
        <Route path="/settings" component={SettingsPage} />
        <Route component={HomePage} />
      </Switch>
      <BottomNav pendingCount={pendingCount} />
    </>
  )
}

/**
 * 画面切り替え時のスクロール位置を管理する。
 * 支出の追加・編集は常に先頭から、一覧系の画面は離れたときの位置に戻す。
 */
function ScrollManager() {
  const [loc] = useLocation()
  const positions = useRef(new Map<string, number>())
  const current = useRef(loc)

  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
    const onScroll = () => positions.current.set(current.current, window.scrollY)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useLayoutEffect(() => {
    current.current = loc
    noteLocation(loc)
    const saved = loc.startsWith('/expense') ? 0 : (positions.current.get(loc) ?? 0)
    window.scrollTo(0, saved)
  }, [loc])

  return null
}
