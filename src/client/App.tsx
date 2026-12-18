import { Route, Router, Switch } from 'wouter'
import { useHashLocation } from 'wouter/use-hash-location'
import { ErrorBox, Spinner } from '@/components/common'
import { BottomNav } from '@/components/Nav'
import { useStore } from '@/lib/store'
import { ExchangesPage } from '@/pages/Exchanges'
import { ExpenseFormPage } from '@/pages/ExpenseForm'
import { LoginPage, ViewerPicker } from '@/pages/Gate'
import { HomePage } from '@/pages/Home'
import { PendingPage } from '@/pages/Pending'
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
      <Switch>
        <Route path="/expense/new">
          <ExpenseFormPage />
        </Route>
        <Route path="/expense/:id">{(p) => <ExpenseFormPage id={p.id} />}</Route>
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
        <Route path="/exchanges" component={ExchangesPage} />
        <Route path="/pending" component={PendingPage} />
        <Route path="/settings" component={SettingsPage} />
        <Route component={HomePage} />
      </Switch>
      <BottomNav pendingCount={pendingCount} />
    </>
  )
}
