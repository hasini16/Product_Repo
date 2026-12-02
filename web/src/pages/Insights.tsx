import { useState } from 'react'
import { Link } from 'wouter'
import type { Exam, Insights } from '../../../shared/types.ts'
import { InsightPanels } from '../charts.tsx'
import { ErrorNote, Loading, api, daysUntil, plural, useLoad } from '../lib.tsx'

export function InsightsPage() {
  const { data, error, reload } = useLoad<{ insights: Insights }>('/insights')
  if (!data) return <Loading error={error} retry={reload} />
  const i = data.insights
  return (
    <>
      <div className="page-head"><h1>Insights</h1></div>
      {i.totalLost === 0 ? (
        <section className="card empty"><h2>No insights yet</h2><p>{i.untagged > 0 ? 'Confirm why you lost marks in your last mock to see your patterns.' : i.headline}</p><Link href="/mocks" className="btn">Go to mocks</Link></section>
      ) : (
        <>
          <p className="headline">{i.headline}</p>
          <div className="panels"><InsightPanels insights={i} /></div>
        </>
      )}
      <Share />
    </>
  )
}

function Share() {
  const { data, reload } = useLoad<{ token: string | null }>('/share')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!data) return null
  const url = data.token ? `${location.origin}/r/${data.token}` : ''
  const act = async (method: 'POST' | 'DELETE') => {
    setBusy(true); setError(null); setCopied(false)
    try { await api('/share', method); await reload() } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true) } catch { setError('Copying is blocked here. Select the link and copy it.') } }
  return (
    <section className="card">
      <h2>Share with a mentor or parent</h2>
      <p>They see your progress and patterns. They don’t see your email, questions, notes or photos.</p>
      {data.token ? (
        <div className="row"><input className="share" readOnly value={url} aria-label="Report link" onFocus={e => e.target.select()} /><button className="btn" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button><button className="btn ghost" disabled={busy} onClick={() => act('DELETE')}>Turn off</button></div>
      ) : <button className="btn" disabled={busy} onClick={() => act('POST')}>Create a link</button>}
      <ErrorNote>{error}</ErrorNote>
    </section>
  )
}

export function Report({ token }: { token: string }) {
  const { data, error, reload } = useLoad<{ name: string; exam: Exam; examDate: string | null; insights: Insights }>(`/report/${encodeURIComponent(token)}`)
  return (
    <>
      <header className="top plain"><a href="/" className="brand"><img src="/favicon.svg" alt="" width="28" height="28" />Rebound</a></header>
      <main>
        {!data ? <Loading error={error} retry={reload} /> : (
          <>
            <div className="page-head"><h1>{data.name}’s {data.exam} report</h1>{data.examDate && daysUntil(data.examDate) > 0 && <span className="chip">{plural(daysUntil(data.examDate), 'day')} to go</span>}</div>
            <p className="headline">{data.insights.headline}</p>
            <section className="tiles">
              <div className="tile hero-tile"><span>Marks in reach</span><b>{data.insights.inReach}</b><small>of {data.insights.totalLost} lost</small></div>
              <div className="tile"><span>Marks won back</span><b>{data.insights.recovered}</b><small>{plural(data.insights.fixed, 'mistake')} fixed</small></div>
              <div className="tile"><span>Open mistakes</span><b>{data.insights.open}</b><small>{data.insights.due} due now</small></div>
              <div className="tile"><span>Streak</span><b>{plural(data.insights.streak, 'day')}</b><small>of re-attempts</small></div>
            </section>
            {data.insights.totalLost > 0 && <div className="panels"><InsightPanels insights={data.insights} /></div>}
          </>
        )}
      </main>
    </>
  )
}
