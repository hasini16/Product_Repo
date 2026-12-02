import { useState } from 'react'
import { useLocation } from 'wouter'
import { ErrorNote, api, useSession } from '../lib.tsx'

export function Profile() {
  const { user, refresh } = useSession()
  const [, go] = useLocation()
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const run = async (f: () => Promise<unknown>) => { setError(null); setNote(null); try { await f() } catch (e) { setError((e as Error).message) } }
  const save = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const body = Object.fromEntries(new FormData(e.currentTarget))
    void run(async () => { await api('/me', 'PATCH', body); await refresh(); setNote('Saved.') })
  }
  const leave = (method: 'POST' | 'DELETE', path: string) => run(async () => { await api(path, method); go('/'); await refresh() })
  return (
    <>
      <div className="page-head"><h1>Profile</h1></div>
      <form className="card form" onSubmit={save}>
        <label>Name<input name="name" defaultValue={user!.name} required maxLength={60} /></label>
        {user!.email && <label>Email<input value={user!.email} disabled /></label>}
        <label>Exam<select name="exam" defaultValue={user!.exam}><option>JEE</option><option>NEET</option></select></label>
        <label>Exam date<input name="examDate" type="date" defaultValue={user!.examDate ?? ''} /></label>
        <ErrorNote>{error}</ErrorNote>
        {note && <p className="ok-note" role="status">{note}</p>}
        <div className="row"><button className="btn">Save</button><button type="button" className="btn ghost" onClick={() => leave('POST', '/auth/logout')}>{user!.isDemo ? 'Leave demo' : 'Sign out'}</button></div>
      </form>
      <section className="card">
        <h2>Delete account</h2>
        <p>Removes your mocks, mistakes and photos. This can’t be undone.</p>
        <button className="btn ghost danger" onClick={() => { if (confirm('Delete your account and everything in it?')) void leave('DELETE', '/me') }}>Delete my account</button>
      </section>
    </>
  )
}
