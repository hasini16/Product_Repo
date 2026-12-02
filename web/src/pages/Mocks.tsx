import { useState } from 'react'
import { Link, useLocation } from 'wouter'
import type { AttemptRow, TestSummary } from '../../../shared/types.ts'
import { ErrorNote, Loading, api, plural, shortDate, todayIST, useLoad, useSession } from '../lib.tsx'

type Row = AttemptRow & { untagged: number; lost: number }

export function Mocks() {
  const { user } = useSession()
  const [, go] = useLocation()
  const tests = useLoad<{ tests: TestSummary[] }>('/tests')
  const hist = useLoad<{ attempts: Row[] }>('/attempts')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (!tests.data || !hist.data) return <Loading error={tests.error ?? hist.error} retry={() => { void tests.reload(); void hist.reload() }} />

  const start = async (testId: string) => {
    setBusy(testId); setError(null)
    try { go(`/mocks/${(await api<{ id: string }>('/attempts', 'POST', { testId })).id}`) } catch (e) { setError((e as Error).message); setBusy(null) }
  }
  const logPaper = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy('paper'); setError(null)
    try {
      const { id } = await api<{ id: string }>('/paper', 'POST', { title: f.get('title'), score: Number(f.get('score')), max: Number(f.get('max')), takenOn: f.get('takenOn') })
      go(`/mocks/${id}`)
    } catch (err) { setError((err as Error).message); setBusy(null) }
  }
  const remove = async (a: Row) => {
    if (!confirm(`Delete “${a.title}” and the mistakes logged from it?`)) return
    try { await api(`/attempts/${a.id}`, 'DELETE'); await hist.reload() } catch (e) { setError((e as Error).message) }
  }
  const mine = tests.data.tests.filter(t => t.exam === user!.exam)
  const others = tests.data.tests.filter(t => t.exam !== user!.exam)
  const card = (t: TestSummary) => (
    <article className="card test" key={t.id}>
      <h3>{t.title}</h3><p>{t.blurb}</p>
      <p className="muted">{t.count} questions · {t.minutes} min · {t.max} marks</p>
      <button className="btn" disabled={busy !== null} onClick={() => start(t.id)} aria-label={`Start ${t.title}`}>{busy === t.id ? 'Starting…' : 'Start'}</button>
    </article>
  )
  return (
    <>
      <div className="page-head"><h1>Mocks</h1></div>
      <ErrorNote>{error}</ErrorNote>
      <div className="grid">{mine.map(card)}</div>
      <details className="card">
        <summary><b>Log a paper mock</b> <span className="muted">Coaching test, AITS or a past-year paper</span></summary>
        <form className="form inline" onSubmit={logPaper}>
          <label>Mock name<input name="title" required maxLength={80} placeholder="AITS 4" /></label>
          <label>Score<input name="score" type="number" required step="1" /></label>
          <label>Out of<input name="max" type="number" required min="1" max="1000" step="1" defaultValue={user!.exam === 'JEE' ? 300 : 720} /></label>
          <label>Taken on<input name="takenOn" type="date" required max={todayIST()} defaultValue={todayIST()} /></label>
          <button className="btn" disabled={busy !== null}>Save and add mistakes</button>
        </form>
      </details>
      <section className="card">
        <h2>History</h2>
        {hist.data.attempts.length === 0 ? <p className="muted">No mocks yet. Your scores will show up here.</p> : (
          <ul className="list">
            {hist.data.attempts.map(a => (
              <li key={a.id}>
                <Link href={`/mocks/${a.id}`}><b>{a.title}</b><small>{shortDate(a.startedAt)}{a.kind === 'paper' ? ' · Paper' : ''}</small></Link>
                <span>{a.status === 'in_progress' ? <span className="chip warn">In progress</span> : a.untagged > 0 ? <span className="chip warn">{a.untagged} to diagnose</span> : <small>{plural(a.lost, 'mark')} logged</small>}</span>
                <b className="num">{a.score === null ? '–' : `${a.score}/${a.maxScore}`}</b>
                <button className="link danger" onClick={() => remove(a)} aria-label={`Delete ${a.title}`}>Delete</button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <h2 className="section-title">Other exam</h2>
      <div className="grid">{others.map(card)}</div>
    </>
  )
}
