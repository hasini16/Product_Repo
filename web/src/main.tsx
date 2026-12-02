import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/instrument-sans'
import './styles.css'
import { StrictMode, useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Link, Redirect, Route, Switch, useLocation } from 'wouter'
import type { User } from '../../shared/types.ts'
import { Loading, SessionContext, api } from './lib.tsx'
import { Landing, SignIn } from './pages/Landing.tsx'
import { Today } from './pages/Today.tsx'
import { Mocks } from './pages/Mocks.tsx'
import { Attempt } from './pages/Attempt.tsx'
import { Fix } from './pages/Fix.tsx'
import { InsightsPage, Report } from './pages/Insights.tsx'
import { Notebook } from './pages/Notebook.tsx'
import { Profile } from './pages/Profile.tsx'

const NAV = [['/', 'Today'], ['/mocks', 'Mocks'], ['/fix', 'Fix queue'], ['/notebook', 'Notebook'], ['/insights', 'Insights']] as const

function Shell({ user, children }: { user: User; children: React.ReactNode }) {
  const [loc] = useLocation()
  return (
    <>
      <header className="top">
        <Link href="/" className="brand"><img src="/favicon.svg" alt="" width="28" height="28" />Rebound</Link>
        <nav aria-label="Main">{NAV.map(([href, label]) => <Link key={href} href={href} className={loc === href ? 'on' : ''} aria-current={loc === href ? 'page' : undefined}>{label}</Link>)}</nav>
        <Link href="/profile" className="who" aria-label="Profile">{user.name}</Link>
      </header>
      {user.isDemo && <div className="demo-bar">You’re in a private demo sandbox with sample data. Change anything you like.</div>}
      <main>{children}</main>
    </>
  )
}

function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [loc] = useLocation()
  const refresh = useCallback(async () => {
    setError(null)
    try { setUser((await api<{ user: User | null }>('/me')).user) } catch (e) { setError((e as Error).message) }
  }, [])
  useEffect(() => { void refresh() }, [refresh])
  useEffect(() => { window.scrollTo(0, 0) }, [loc])

  const isReport = loc.startsWith('/r/')
  if (isReport) return <Switch><Route path="/r/:token">{p => <Report token={p.token} />}</Route></Switch>
  if (user === undefined) return <main className="boot"><Loading error={error} retry={refresh} /></main>
  return (
    <SessionContext.Provider value={{ user, refresh }}>
      {user === null ? (
        <Switch>
          <Route path="/login"><SignIn mode="login" /></Route>
          <Route path="/signup"><SignIn mode="signup" /></Route>
          <Route path="/"><Landing /></Route>
          <Route><Redirect to="/login" /></Route>
        </Switch>
      ) : (
        <Shell user={user}>
          <Switch>
            <Route path="/"><Today /></Route>
            <Route path="/mocks"><Mocks /></Route>
            <Route path="/mocks/:id">{p => <Attempt key={p.id} id={p.id} />}</Route>
            <Route path="/fix"><Fix /></Route>
            <Route path="/notebook"><Notebook /></Route>
            <Route path="/insights"><InsightsPage /></Route>
            <Route path="/profile"><Profile /></Route>
            <Route><Redirect to="/" /></Route>
          </Switch>
        </Shell>
      )}
    </SessionContext.Provider>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
