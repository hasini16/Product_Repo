import { useState } from 'react'
import { Link, useLocation } from 'wouter'
import { ErrorNote, api, useSession } from '../lib.tsx'

export function useDemo() {
  const { refresh } = useSession()
  const [, go] = useLocation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const start = async () => {
    setBusy(true); setError(null)
    try { await api('/auth/demo', 'POST'); go('/'); await refresh() } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  return { start, busy, error }
}

export function Landing() {
  const demo = useDemo()
  return (
    <div className="landing">
      <header className="top plain">
        <span className="brand"><img src="/favicon.svg" alt="" width="28" height="28" />Rebound</span>
        <span className="spacer" />
        <Link href="/login" className="btn ghost">Sign in</Link>
      </header>
      <section className="hero">
        <div>
          <p className="kicker">For JEE and NEET aspirants</p>
          <h1>You already know enough to score more.</h1>
          <p className="lede">Rebound finds the marks you lost in your last mock to slips, misreads and bad guesses. Then it makes you re-attempt each one until it stays fixed.</p>
          <div className="row">
            <button className="btn big" onClick={demo.start} disabled={demo.busy}>{demo.busy ? 'Setting up your sandbox…' : 'Try the live demo'}</button>
            <Link href="/signup" className="btn big ghost">Create an account</Link>
          </div>
          <p className="muted">The demo needs no sign-up. You get your own sandbox with three weeks of sample data.</p>
          <ErrorNote>{demo.error}</ErrorNote>
        </div>
        <figure className="sheet" aria-label="Example: a 12 out of 24 score, with 10 more marks in reach">
          <figcaption>Example mock <b>12 / 24</b></figcaption>
          {[['1', 'B', 'ok', ''], ['2', 'D', 'bad', 'Misread it'], ['3', 'A', 'ok', ''], ['4', 'C', 'bad', 'Calculation slip'], ['5', 'A', 'ok', ''], ['6', 'B', 'study', 'Concept gap']].map(([n, pick, kind, why]) => (
            <div className="sheet-row" key={n}><span>{n}</span>{['A', 'B', 'C', 'D'].map(l => <i key={l} className={l === pick ? `fill ${kind}` : ''}>{l}</i>)}<em className={kind}>{why}</em></div>
          ))}
          <p><b>+10 marks</b> were in reach</p>
        </figure>
      </section>
      <section className="steps">
        <article><b>1</b><h2>Diagnose</h2><p>Take a mini mock, or log your coaching paper. Rebound reads the option you chose and the time you spent to suggest why each mark was lost. You confirm in one tap.</p></article>
        <article><b>2</b><h2>Re-attempt</h2><p>Each mistake returns after 1, 3 and 7 days. For Rebound’s own questions you often get a twin with new numbers, so you can’t memorise the option.</p></article>
        <article><b>3</b><h2>Win it back</h2><p>Four right in a row, on time, and the mistake counts as fixed. Share one link so a mentor or parent can follow along.</p></article>
      </section>
    </div>
  )
}

export function SignIn({ mode }: { mode: 'login' | 'signup' }) {
  const { refresh } = useSession()
  const [, go] = useLocation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const demo = useDemo()
  const signup = mode === 'signup'
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      await api(`/auth/${mode}`, 'POST', Object.fromEntries(new FormData(e.currentTarget)))
      go('/'); await refresh()
    } catch (err) { setError((err as Error).message); setBusy(false) }
  }
  return (
    <main className="auth">
      <Link href="/" className="brand"><img src="/favicon.svg" alt="" width="28" height="28" />Rebound</Link>
      <form className="card form" onSubmit={submit}>
        <h1>{signup ? 'Create your account' : 'Sign in'}</h1>
        {signup && <label>Name<input name="name" required maxLength={60} autoComplete="name" /></label>}
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" required minLength={signup ? 8 : undefined} autoComplete={signup ? 'new-password' : 'current-password'} />{signup && <small>At least 8 characters</small>}</label>
        {signup && <fieldset><legend>Exam</legend><label className="pill"><input type="radio" name="exam" value="JEE" defaultChecked />JEE</label><label className="pill"><input type="radio" name="exam" value="NEET" />NEET</label></fieldset>}
        <ErrorNote>{error}</ErrorNote>
        <button className="btn" disabled={busy}>{busy ? 'One moment…' : signup ? 'Create account' : 'Sign in'}</button>
        <p className="muted">{signup ? <>Already have an account? <Link href="/login">Sign in</Link></> : <>New here? <Link href="/signup">Create an account</Link></>}</p>
      </form>
      <button className="link" onClick={demo.start} disabled={demo.busy}>{demo.busy ? 'Setting up…' : 'Or try the demo without an account'}</button>
      <ErrorNote>{demo.error}</ErrorNote>
    </main>
  )
}
