import { useState } from 'react'
import type { Mistake, Reason } from '../../../shared/types.ts'
import { EXAM_SUBJECTS, REASONS, reasonInfo } from '../../../shared/types.ts'
import { ErrorNote, Loading, api, plural, useLoad, useSession } from '../lib.tsx'
import { MistakeState } from './Attempt.tsx'

export function Notebook() {
  const { user } = useSession()
  const { data, error, reload } = useLoad<{ mistakes: Mistake[] }>('/mistakes')
  const [status, setStatus] = useState<'all' | 'open' | 'fixed'>('all')
  const [subject, setSubject] = useState('')
  const [reason, setReason] = useState('')
  const [failed, setFailed] = useState<string | null>(null)
  if (!data) return <Loading error={error} retry={reload} />
  const shown = data.mistakes.filter(m => (status === 'all' || m.status === status) && (!subject || m.subject === subject) && (!reason || m.reason === reason))
  const remove = async (m: Mistake) => {
    if (!confirm('Delete this mistake and its re-attempts?')) return
    try { await api(`/mistakes/${m.id}`, 'DELETE'); await reload() } catch (e) { setFailed((e as Error).message) }
  }
  return (
    <>
      <div className="page-head"><h1>Mistake notebook</h1></div>
      <details className="card"><summary><b>Add a mistake</b> <span className="muted">From a book, a class test or a paper mock</span></summary><MistakeForm onSaved={reload} bare /></details>
      <div className="filters">
        <select aria-label="Status" value={status} onChange={e => setStatus(e.target.value as typeof status)}><option value="all">Open and fixed</option><option value="open">Open</option><option value="fixed">Fixed</option></select>
        <select aria-label="Subject" value={subject} onChange={e => setSubject(e.target.value)}><option value="">All subjects</option>{[...new Set([...EXAM_SUBJECTS[user!.exam], ...data.mistakes.map(m => m.subject)])].map(s => <option key={s}>{s}</option>)}</select>
        <select aria-label="Reason" value={reason} onChange={e => setReason(e.target.value)}><option value="">All reasons</option>{REASONS.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}</select>
        <span className="muted">{plural(shown.length, 'mistake')}</span>
      </div>
      <ErrorNote>{failed}</ErrorNote>
      {shown.length === 0 && <div className="card empty"><h2>{data.mistakes.length ? 'Nothing matches these filters' : 'No mistakes yet'}</h2><p>{data.mistakes.length ? 'Try a wider filter.' : 'Take a mock and confirm your reasons, or add one above.'}</p></div>}
      {shown.map(m => (
        <article className="card lost" key={m.id}>
          <p className="muted">{m.subject} · {m.chapter} · −{m.marksLost} marks</p>
          <h3 className="qtext">{m.prompt}</h3>
          {m.notes && <p>{m.notes}</p>}
          {m.hasPhoto && <img className="photo" src={`/api/mistakes/${m.id}/photo`} alt="Your photo of the question" loading="lazy" />}
          <div className="row between"><p><span className="chip">{reasonInfo(m.reason).label}</span> <MistakeState m={m} /></p><button className="link danger" onClick={() => remove(m)}>Delete</button></div>
        </article>
      ))}
    </>
  )
}

/** Shrinks a phone photo to a small JPEG in the browser before it is uploaded. */
async function shrink(file: File): Promise<string> {
  let bmp: ImageBitmap
  try { bmp = await createImageBitmap(file) } catch { throw new Error('That photo could not be read. Try a JPEG or PNG.') }
  for (const [side, quality] of [[1200, 0.75], [900, 0.65], [700, 0.5]] as const) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
    g.drawImage(bmp, 0, 0, c.width, c.height)
    const url = c.toDataURL('image/jpeg', quality)
    if (url.length < 580_000) return url
  }
  throw new Error('That photo is too large. Try cropping it.')
}

export function MistakeForm({ attemptId, onSaved, bare }: { attemptId?: string; onSaved: () => Promise<void>; bare?: boolean }) {
  const { user } = useSession()
  const [reason, setReason] = useState<Reason | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    if (!reason) return setError('Choose why you lost it')
    const f = new FormData(form)
    const file = f.get('photo') as File
    setBusy(true); setError(null); setSaved(false)
    try {
      await api('/mistakes', 'POST', {
        attemptId, subject: f.get('subject'), chapter: f.get('chapter'), prompt: f.get('prompt'), notes: f.get('notes'),
        skipped: f.get('outcome') === 'skipped', reason, photo: file?.size ? await shrink(file) : undefined,
      })
      form.reset(); setReason(null); setSaved(true)
      await onSaved()
    } catch (err) { setError((err as Error).message) }
    setBusy(false)
  }
  return (
    <form className={bare ? 'form' : 'card form'} onSubmit={submit}>
      {!bare && <h2>Add a mistake from this mock</h2>}
      <div className="form inline">
        <label>Subject<select name="subject">{EXAM_SUBJECTS[user!.exam].map(s => <option key={s}>{s}</option>)}</select></label>
        <label>Chapter<input name="chapter" required maxLength={60} placeholder="Thermodynamics" /></label>
        <label>What happened<select name="outcome"><option value="wrong">Marked wrong (−5)</option><option value="skipped">Left blank (−4)</option></select></label>
      </div>
      <label>The question, in short<textarea name="prompt" required maxLength={1000} rows={2} placeholder="Enough to recognise it, or add a photo" /></label>
      <label><span>Photo <span className="muted">(optional)</span></span><input name="photo" type="file" accept="image/*" /></label>
      <label><span>Correct method or answer <span className="muted">(shown after you re-attempt)</span></span><textarea name="notes" maxLength={1000} rows={2} /></label>
      <div><span className="label">Why did you lose it?</span>
        <div className="reasons" role="radiogroup" aria-label="Why did you lose it?">{REASONS.map(r => <button type="button" key={r.id} role="radio" aria-checked={reason === r.id} title={r.hint} className={reason === r.id ? 'on' : ''} onClick={() => setReason(r.id)}>{r.label}</button>)}</div></div>
      <ErrorNote>{error}</ErrorNote>
      {saved && <p className="ok-note" role="status">Added to your fix queue.</p>}
      <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add mistake'}</button>
    </form>
  )
}
