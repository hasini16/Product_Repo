import { useEffect, useRef, useState } from 'react'
import { Link } from 'wouter'
import type { QueueItem, ReviewResult } from '../../../shared/types.ts'
import { reasonInfo } from '../../../shared/types.ts'
import { ApiError, ErrorNote, LETTERS, Loading, Stage, api, dueLabel, plural, shortDate, useLoad } from '../lib.tsx'

interface Queue { items: QueueItem[]; later: number; nextDue: string | null; week: { day: string; count: number }[] }

export function Fix() {
  const [ahead, setAhead] = useState(false)
  const { data, error, reload } = useLoad<Queue>(ahead ? '/queue?ahead=1' : '/queue')
  const [pos, setPos] = useState(0)
  const [tally, setTally] = useState({ done: 0, right: 0, fixed: 0 })
  if (!data) return <Loading error={error} retry={reload} />
  const item = data.items[pos]

  if (!item) {
    return (
      <>
        <div className="page-head"><h1>Fix queue</h1></div>
        <section className="card empty">
          <h2>{tally.done > 0 ? `Session done: ${tally.right} of ${tally.done} right` : data.later > 0 ? 'Nothing is due right now' : 'Your queue is empty'}</h2>
          {tally.fixed > 0 && <p><b>{plural(tally.fixed, 'mistake')} fixed for good.</b></p>}
          {data.later > 0 || tally.done > 0
            ? <p>{tally.done > 0 ? 'Each one comes back when you are about to forget it.' : `Next: ${dueLabel(data.nextDue!).toLowerCase()}, ${shortDate(data.nextDue!)}.`}</p>
            : <p>Take a mock or log a paper mistake to fill it.</p>}
          <div className="row center">
            <Link href="/" className="btn">Back to today</Link>
            {!ahead && data.later > 0 && <button className="btn ghost" onClick={() => { setAhead(true); setPos(0); setTally({ done: 0, right: 0, fixed: 0 }) }}>Practise ahead</button>}
          </div>
          {!ahead && data.later > 0 && <p className="muted">Practising ahead doesn’t move a mistake closer to fixed. Only on-time recall does.</p>}
        </section>
        {tally.done === 0 && <Week week={data.week} />}
      </>
    )
  }
  return (
    <>
      <div className="page-head"><h1>Fix queue</h1><span className="chip">{pos + 1} of {data.items.length}</span></div>
      <progress max={data.items.length} value={pos} aria-label="Progress through the queue" />
      <Card key={item.mistake.id} item={item} isLast={pos === data.items.length - 1}
        onResult={r => setTally(t => ({ done: t.done + 1, right: t.right + (r.correct ? 1 : 0), fixed: t.fixed + (r.status === 'fixed' ? 1 : 0) }))}
        onNext={() => setPos(p => p + 1)} />
    </>
  )
}

function Week({ week }: { week: Queue['week'] }) {
  const max = Math.max(1, ...week.map(d => d.count))
  return (
    <section className="card"><h2>The week ahead</h2>
      <ol className="week">{week.map((d, i) => (
        <li key={d.day}><b>{d.count || ''}</b><i style={{ height: `${(d.count / max) * 64}px` }} /><small>{i === 0 ? 'Today' : shortDate(d.day)}</small></li>
      ))}</ol>
    </section>
  )
}

function Card({ item, isLast, onResult, onNext }: { item: QueueItem; isLast: boolean; onResult: (r: ReviewResult) => void; onNext: () => void }) {
  const { mistake: m, question: q, early } = item
  const [choice, setChoice] = useState<number | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [result, setResult] = useState<ReviewResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const next = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (result) next.current?.focus() }, [result])

  const send = async (body: { choice?: number; gotIt?: boolean }) => {
    setBusy(true); setError(null)
    try {
      const r = await api<ReviewResult>(`/mistakes/${m.id}/review`, 'POST', { round: m.reviewCount, ...body })
      setResult(r); onResult(r)
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) return onNext() // recorded in another tab
      setError((e as Error).message)
    }
    setBusy(false)
  }
  const verdict = result && (result.status === 'fixed'
    ? `Fixed. You won back ${plural(m.marksLost, 'mark')}.`
    : result.correct
      ? result.early ? `Right. It still comes back on ${shortDate(result.dueOn!)}, since this was ahead of time.` : `Right. Comes back ${dueLabel(result.dueOn!).toLowerCase()}.`
      : 'Not yet. Back to the start, due tomorrow.')

  return (
    <section className="card question">
      <div className="row between">
        <p className="muted">{m.subject} · {m.chapter}</p>
        <span className="row tight"><span className="chip">{reasonInfo(m.reason).label}</span><Stage stage={result ? result.stage : m.stage} fixed={result?.status === 'fixed'} /></span>
      </div>
      {q?.isTwin && <p className="twin">Same concept, new question</p>}
      {early && <p className="twin">Ahead of schedule: due {shortDate(m.dueOn!)}</p>}
      <h2 className="qtext">{q ? q.q : m.prompt}</h2>
      {m.hasPhoto && <img className="photo" src={`/api/mistakes/${m.id}/photo`} alt="Your photo of the question" />}

      {q ? (
        <div className="options" role="radiogroup" aria-label="Options">
          {q.options.map((o, i) => {
            const state = result ? (i === result.correctOption ? 'right' : i === choice ? 'wrong' : '') : choice === i ? 'on' : ''
            return <button key={i} role="radio" aria-checked={choice === i} className={`option ${state}`} disabled={!!result || busy} onClick={() => setChoice(i)}><i>{LETTERS[i]}</i><span>{o}</span>{state === 'right' && <em>Correct answer</em>}{state === 'wrong' && <em>Your answer</em>}</button>
          })}
        </div>
      ) : !revealed && !result && <p className="muted">Solve it on paper first. Then check your notes.</p>}
      {!q && (revealed || result) && <div className="notes"><b>Your notes</b><p>{m.notes || 'No notes saved. Check your book or solution sheet.'}</p></div>}

      <ErrorNote>{error}</ErrorNote>
      {result ? (
        <div className={`verdict ${result.correct ? 'ok' : 'no'}`} role="status">
          <b>{verdict}</b>
          {q && <p>{result.solution}</p>}
          {!result.correct && <p className="muted">{reasonInfo(m.reason).advice}</p>}
          <button ref={next} className="btn" onClick={onNext}>{isLast ? 'Finish' : 'Next'}</button>
        </div>
      ) : q ? (
        <button className="btn" disabled={choice === null || busy} onClick={() => send({ choice: choice! })}>{busy ? 'Checking…' : 'Check'}</button>
      ) : revealed ? (
        <div className="row"><button className="btn" disabled={busy} onClick={() => send({ gotIt: true })}>I got it</button><button className="btn ghost" disabled={busy} onClick={() => send({ gotIt: false })}>Not yet</button></div>
      ) : (
        <button className="btn" onClick={() => setRevealed(true)}>Check my notes</button>
      )}
    </section>
  )
}
