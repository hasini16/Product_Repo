import { Link } from 'wouter'
import type { Insights } from '../../../shared/types.ts'
import { Loading, daysUntil, plural, useLoad, useSession } from '../lib.tsx'

export function Today() {
  const { user } = useSession()
  const { data, error, reload } = useLoad<{ insights: Insights }>('/insights')
  const { data: hist } = useLoad<{ attempts: { id: string; status: string; title: string; untagged: number }[] }>('/attempts')
  if (!data) return <Loading error={error} retry={reload} />
  const i = data.insights
  const left = user!.examDate ? daysUntil(user!.examDate) : null
  const pending = hist?.attempts.find(a => a.untagged > 0)
  const running = hist?.attempts.find(a => a.status === 'in_progress')
  const isNew = i.trend.length === 0 && i.totalLost === 0 && !running

  return (
    <>
      <div className="page-head">
        <h1>{isNew ? `Welcome, ${user!.name}` : 'Today'}</h1>
        {left !== null && left >= 0 && <span className="chip">{left === 0 ? 'Exam today' : `${plural(left, 'day')} to ${user!.exam}`}</span>}
      </div>

      {running && <div className="notice">You have a mock in progress: {running.title}. <Link href={`/mocks/${running.id}`}>Continue it</Link></div>}
      {pending && <div className="notice">{plural(pending.untagged, 'mistake')} from {pending.title} still {pending.untagged === 1 ? 'needs' : 'need'} a reason. <Link href={`/mocks/${pending.id}`}>Diagnose now</Link></div>}

      {isNew ? (
        <section className="card action">
          <div><h2>Start with a six-question mock</h2><p>It takes a few minutes and shows which marks you lose for no good reason.</p></div>
          <Link href="/mocks" className="btn big">Choose a mock</Link>
        </section>
      ) : (
        <>
          <section className="card action">
            {i.due > 0 ? (
              <><div><h2>{plural(i.due, 're-attempt')} due</h2><p>About {Math.max(1, Math.round(i.due * 1.5))} minutes. Clearing these on time is what makes them stick.</p></div><Link href="/fix" className="btn big">Start re-attempts</Link></>
            ) : i.open > 0 ? (
              <><div><h2>You’re done for today</h2><p>{plural(i.open, 'mistake')} will come back when the gap is right.</p></div><Link href="/mocks" className="btn big">Take a mock</Link></>
            ) : (
              <><div><h2>Your queue is empty</h2><p>Take a mock or log a paper to find the next marks to win back.</p></div><Link href="/mocks" className="btn big">Go to mocks</Link></>
            )}
          </section>
          <section className="tiles">
            <div className="tile hero-tile"><span>Marks in reach</span><b>{i.inReach}</b><small>of {i.totalLost} lost across your mocks</small></div>
            <div className="tile"><span>Marks won back</span><b>{i.recovered}</b><small>{plural(i.fixed, 'mistake')} fixed for good</small></div>
            <div className="tile"><span>Streak</span><b>{plural(i.streak, 'day')}</b><small>{i.due > 0 ? 'Re-attempt today to extend it' : 'Nothing due right now'}</small></div>
            <div className="tile"><span>Right on re-attempt</span><b>{i.retentionPct === null ? '–' : `${i.retentionPct}%`}</b><small>all re-attempts so far</small></div>
          </section>
          {i.focus.length > 0 && (
            <section className="card">
              <h2>What to change next</h2>
              <ol className="focus">{i.focus.map(f => <li key={f.title}><b>{f.title}</b><p>{f.detail}</p></li>)}</ol>
              <Link href="/insights">See all insights</Link>
            </section>
          )}
        </>
      )}
    </>
  )
}
