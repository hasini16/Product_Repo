import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import type { User } from '../../shared/types.ts'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export async function api<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api' + path, {
      method,
      headers: { 'x-requested-with': 'rebound', ...(body !== undefined && { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'You seem to be offline. Check your connection and try again.')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, data?.error ?? 'Something went wrong. Please try again.')
  return data as T
}

export function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    setError(null)
    try { setData(await api<T>(path)) } catch (e) { setError((e as Error).message) }
  }, [path])
  useEffect(() => { setData(null); void load() }, [load])
  return { data, error, reload: load }
}

interface Session { user: User | null; refresh: () => Promise<void> }
export const SessionContext = createContext<Session>({ user: null, refresh: async () => {} })
export const useSession = () => useContext(SessionContext)

const IST = 'Asia/Kolkata'
export const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: IST }).format(new Date())
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)
export const shortDate = (d: string) =>
  new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: d.length === 10 ? 'UTC' : IST }).format(new Date(d))
export function dueLabel(ymd: string) {
  const n = daysBetween(todayIST(), ymd)
  return n <= 0 ? 'Due now' : n === 1 ? 'Tomorrow' : `In ${n} days`
}
export const daysUntil = (ymd: string) => daysBetween(todayIST(), ymd)
export const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
export const LETTERS = ['A', 'B', 'C', 'D']

export function Loading({ error, retry }: { error?: string | null; retry?: () => void }) {
  if (error) return <div className="card empty" role="alert"><h2>That didn’t load</h2><p>{error}</p>{retry && <button className="btn" onClick={retry}>Try again</button>}</div>
  return <div className="skeleton" role="status" aria-label="Loading"><i /><i /><i /></div>
}

export function ErrorNote({ children }: { children: React.ReactNode }) {
  return children ? <p className="error" role="alert">{children}</p> : null
}

/** Four OMR bubbles: how far a mistake is from being fixed. */
export function Stage({ stage, fixed }: { stage: number; fixed?: boolean }) {
  const done = fixed ? 4 : stage
  return (
    <span className="stage" role="img" aria-label={`${done} of 4 correct re-attempts`}>
      {[0, 1, 2, 3].map(i => <i key={i} className={i < done ? 'on' : ''} />)}
    </span>
  )
}
