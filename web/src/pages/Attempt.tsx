import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'wouter'
import type { Answers, AttemptRow, Mistake, PublicQuestion, Reason, ReviewedQuestion } from '../../../shared/types.ts'
import { REASONS, inReachMarks, reasonInfo } from '../../../shared/types.ts'
import { ScoreBar } from '../charts.tsx'
import { ErrorNote, LETTERS, Loading, Stage, api, clock, dueLabel, plural, useLoad } from '../lib.tsx'
import { MistakeForm } from './Notebook.tsx'

interface Data { attempt: AttemptRow; questions?: PublicQuestion[]; remainingMs?: number; reviewed?: ReviewedQuestion[]; mistakes?: Mistake[] }

export function Attempt({ id }: { id: string }) {
  const { data, error, reload } = useLoad<Data>(`/attempts/${id}`)
  if (!data) return <Loading error={error} retry={reload} />
  if (data.attempt.status === 'in_progress') return <Exam attempt={data.attempt} questions={data.questions!} remainingMs={data.remainingMs!} onDone={reload} />
  if (data.attempt.kind === 'paper') return <Paper attempt={data.attempt} mistakes={data.mistakes!} reload={reload} />
  return <Autopsy attempt={data.attempt} reviewed={data.reviewed!} reload={reload} />
}

// ---------- sitting a mock ----------
function Exam({ attempt, questions, remainingMs, onDone }: { attempt: AttemptRow; questions: PublicQuestion[]; remainingMs: number; onDone: () => Promise<void> }) {
  const key = `rebound:attempt:${attempt.id}`
  const [saved] = useState<{ answers: Answers; at: number }>(() => {
    try { return JSON.parse(localStorage.getItem(key) ?? '') } catch { return { answers: {}, at: 0 } }
  })
  const [answers, setAnswers] = useState<Answers>(saved.answers)
  const [at, setAt] = useState(saved.at)
  const [left, setLeft] = useState(remainingMs)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ref = useRef({ answers, at, since: performance.now(), sent: false })
  ref.current.answers = answers
  ref.current.at = at
  const dialog = useRef<HTMLDialogElement>(null)

  /** Adds the time spent on the current question since the last look, and saves the sheet on this device. */
  const bank = useCallback((change?: { choice: number | null }) => {
    const r = ref.current
    const now = performance.now()
    const q = questions[r.at].id
    const prev = r.answers[q] ?? { choice: null, ms: 0 }
    const next = { ...r.answers, [q]: { choice: change ? change.choice : prev.choice, ms: prev.ms + (now - r.since) } }
    r.since = now
    r.answers = next
    setAnswers(next)
    try { localStorage.setItem(key, JSON.stringify({ answers: next, at: r.at })) } catch { /* private mode: the sheet still lives in memory */ }
    return next
  }, [key, questions])

  const submit = useCallback(async () => {
    if (ref.current.sent) return
    ref.current.sent = true
    dialog.current?.close()
    setBusy(true); setError(null)
    try {
      await api(`/attempts/${attempt.id}/submit`, 'POST', { answers: bank() })
      try { localStorage.removeItem(key) } catch { /* nothing to clean up */ }
      await onDone()
    } catch (e) {
      ref.current.sent = false
      setError(`${(e as Error).message} Your answers are saved on this device.`)
      setBusy(false)
    }
  }, [attempt.id, bank, key, onDone])

  useEffect(() => {
    const end = performance.now() + remainingMs
    let fired = false
    const tick = () => {
      const ms = end - performance.now()
      setLeft(ms)
      if (ms <= 0 && !fired) { fired = true; void submit() }
    }
    tick()
    const t = setInterval(tick, 500)
    return () => clearInterval(t)
  }, [remainingMs, submit])

  const move = (to: number) => { bank(); ref.current.at = to; setAt(to); bank() }
  const q = questions[at]
  const choice = answers[q.id]?.choice ?? null
  const unanswered = questions.filter(x => (answers[x.id]?.choice ?? null) === null).length

  return (
    <div className="exam">
      <div className="exam-head">
        <b>{attempt.title}</b>
        <span className={left < 60_000 ? 'timer low' : 'timer'} role="timer" aria-label="Time left">{clock(left)}</span>
      </div>
      <nav className="palette" aria-label="Questions">
        {questions.map((x, i) => (
          <button key={x.id} onClick={() => move(i)} aria-current={i === at ? 'true' : undefined} aria-label={`Question ${i + 1}${(answers[x.id]?.choice ?? null) !== null ? ', answered' : ''}`}
            className={`${i === at ? 'now' : ''} ${(answers[x.id]?.choice ?? null) !== null ? 'done' : ''}`}>{i + 1}</button>
        ))}
      </nav>
      <section className="card question">
        <p className="muted">{q.subject} · Question {at + 1} of {questions.length}</p>
        <h1 className="qtext">{q.q}</h1>
        <div className="options" role="radiogroup" aria-label="Options">
          {q.options.map((o, i) => (
            <button key={i} role="radio" aria-checked={choice === i} className={choice === i ? 'option on' : 'option'} onClick={() => bank({ choice: i })} disabled={busy}>
              <i>{LETTERS[i]}</i><span>{o}</span>
            </button>
          ))}
        </div>
        <div className="row between">
          <button className="link" onClick={() => bank({ choice: null })} disabled={choice === null || busy}>Clear answer</button>
          <div className="row">
            <button className="btn ghost" onClick={() => move(at - 1)} disabled={at === 0 || busy}>Back</button>
            {at < questions.length - 1
              ? <button className="btn" onClick={() => move(at + 1)} disabled={busy}>Next</button>
              : <button className="btn" onClick={() => { bank(); dialog.current?.showModal() }} disabled={busy}>{busy ? 'Submitting…' : 'Finish'}</button>}
          </div>
        </div>
        <ErrorNote>{error}</ErrorNote>
      </section>
      <div className="row between">
        <p className="muted">+4 correct, −1 wrong, 0 blank</p>
        <button className="link" onClick={() => { bank(); dialog.current?.showModal() }} disabled={busy}>Submit now</button>
      </div>
      <dialog ref={dialog} aria-labelledby="submit-title">
        <h2 id="submit-title">Submit this mock?</h2>
        <p>{unanswered === 0 ? 'You answered every question.' : `${plural(unanswered, 'question')} left blank. Blanks cost no negative marks.`}</p>
        <div className="row"><button className="btn" onClick={submit}>Submit</button><button className="btn ghost" onClick={() => dialog.current?.close()}>Keep going</button></div>
      </dialog>
    </div>
  )
}

// ---------- diagnosing it ----------
function Autopsy({ attempt, reviewed, reload }: { attempt: AttemptRow; reviewed: ReviewedQuestion[]; reload: () => Promise<void> }) {
  const lost = reviewed.filter(r => r.mistake)
  const pending = lost.filter(r => r.mistake!.status === 'untagged')
  const [reasons, setReasons] = useState<Record<string, Reason>>(() => Object.fromEntries(pending.map(r => [r.mistake!.id, r.mistake!.reason])))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const reasonOf = (m: Mistake) => (m.status === 'untagged' ? reasons[m.id] ?? m.reason : m.reason)
  const inReach = lost.reduce((n, r) => n + inReachMarks({ ...r.mistake!, reason: reasonOf(r.mistake!) }), 0)
  const score = attempt.score!
  const confirmAll = async () => {
    setBusy(true); setError(null)
    try { await api(`/attempts/${attempt.id}/confirm`, 'POST', { reasons }); await reload(); window.scrollTo({ top: 0 }) } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  return (
    <>
      <section className="card result">
        <p className="muted">{attempt.title}</p>
        <h1>You scored <span>{score}</span> out of {attempt.maxScore}</h1>
        {lost.length === 0
          ? <p className="lede">A clean sheet. Every mark is yours.</p>
          : <p className="lede">{inReach > 0 ? <><b>{inReach} more {inReach === 1 ? 'mark was' : 'marks were'} in reach</b> without learning anything new.</> : 'The marks you lost need study or pacing, not just care.'}</p>}
        <ScoreBar score={score} inReach={inReach} max={attempt.maxScore} />
        {pending.length === 0 && lost.length > 0 && <div className="row"><Link href="/fix" className="btn">Go to fix queue</Link><Link href="/insights" className="btn ghost">See insights</Link></div>}
        {lost.length === 0 && <Link href="/mocks" className="btn">Take another mock</Link>}
      </section>

      {lost.length > 0 && <h2 className="section-title">{pending.length > 0 ? `Why did you lose ${pending.length === 1 ? 'it' : 'them'}? Confirm or change each reason.` : 'Your mistakes'}</h2>}
      {lost.map(r => {
        const m = r.mistake!
        const reason = reasonOf(m)
        return (
          <article className="card lost" key={r.id}>
            <p className="muted">Q{reviewed.indexOf(r) + 1} · {r.subject} · {r.chapter} · {Math.round(r.ms / 1000)}s · <b>−{m.marksLost} {m.marksLost === 1 ? 'mark' : 'marks'}</b></p>
            <h3 className="qtext">{r.q}</h3>
            <p className="answers"><span>{r.choice === null ? 'You left it blank' : <>You marked <b>{LETTERS[r.choice]}. {r.options[r.choice]}</b></>}</span><span>Answer <b>{LETTERS[r.correct]}. {r.options[r.correct]}</b></span></p>
            {m.status === 'untagged' ? (
              <>
                <p className="why">{m.reasonWhy}. <span className="muted">Our guess: {reasonInfo(m.reason).label.toLowerCase()}.</span></p>
                <div className="reasons" role="radiogroup" aria-label={`Why you lost question ${reviewed.indexOf(r) + 1}`}>
                  {REASONS.map(x => <button key={x.id} role="radio" aria-checked={reason === x.id} title={x.hint} className={reason === x.id ? 'on' : ''} onClick={() => setReasons(s => ({ ...s, [m.id]: x.id }))}>{x.label}</button>)}
                </div>
              </>
            ) : <p><span className="chip">{reasonInfo(reason).label}</span> <MistakeState m={m} /></p>}
            <details><summary>Solution</summary><p>{r.solution}</p></details>
          </article>
        )
      })}
      {pending.length > 0 && (
        <div className="sticky"><ErrorNote>{error}</ErrorNote>
          <button className="btn big" onClick={confirmAll} disabled={busy}>{busy ? 'Adding…' : `Add ${pending.length} to my fix queue`}</button></div>
      )}
      {lost.length < reviewed.length && (
        <details className="card"><summary><b>{plural(reviewed.length - lost.length, 'question')} you got right</b></summary>
          {reviewed.filter(r => !r.mistake && r.choice === r.correct).map(r => <div key={r.id} className="right"><p>{r.q}</p><p className="muted">{LETTERS[r.correct]}. {r.options[r.correct]} · {r.solution}</p></div>)}
        </details>
      )}
    </>
  )
}

export function MistakeState({ m }: { m: Mistake }) {
  if (m.status === 'fixed') return <><Stage stage={4} fixed /> <small>Fixed</small></>
  if (m.status === 'superseded') return <small>Replaced by a later mock</small>
  return <><Stage stage={m.stage} /> <small>{dueLabel(m.dueOn!)}</small></>
}

// ---------- a paper mock ----------
function Paper({ attempt, mistakes, reload }: { attempt: AttemptRow; mistakes: Mistake[]; reload: () => Promise<void> }) {
  const inReach = mistakes.reduce((n, m) => n + inReachMarks(m), 0)
  return (
    <>
      <section className="card result">
        <p className="muted">{attempt.title} · Paper</p>
        <h1>You scored <span>{attempt.score}</span> out of {attempt.maxScore}</h1>
        {mistakes.length > 0 && <p className="lede"><b>{plural(inReach, 'mark')} in reach</b> from the {plural(mistakes.length, 'mistake')} you logged.</p>}
      </section>
      <MistakeForm attemptId={attempt.id} onSaved={reload} />
      {mistakes.map(m => (
        <article className="card lost" key={m.id}>
          <p className="muted">{m.subject} · {m.chapter} · −{m.marksLost} marks</p>
          <h3 className="qtext">{m.prompt}</h3>
          {m.hasPhoto && <img className="photo" src={`/api/mistakes/${m.id}/photo`} alt="Your photo of the question" loading="lazy" />}
          <p><span className="chip">{reasonInfo(m.reason).label}</span> <MistakeState m={m} /></p>
        </article>
      ))}
    </>
  )
}
