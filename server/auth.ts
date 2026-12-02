import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { Request, Response } from 'express'
import type { User } from '../shared/types.ts'
import type { Db } from './db.ts'

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>
const COOKIE = 'rebound_session'
const SESSION_DAYS = 30

export async function hashPassword(pw: string) {
  const salt = randomBytes(16)
  return `${salt.toString('hex')}:${(await scrypt(pw, salt, 64)).toString('hex')}`
}

export async function verifyPassword(pw: string, stored: string | null) {
  // Hash even when the account does not exist, so response time does not reveal which emails are registered.
  const [salt, hash] = (stored ?? `${'00'.repeat(16)}:${'00'.repeat(64)}`).split(':')
  const got = await scrypt(pw, Buffer.from(salt, 'hex'), 64)
  return timingSafeEqual(got, Buffer.from(hash, 'hex')) && stored !== null
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex')

function readCookie(req: Request) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, v] = part.trim().split('=')
    if (k === COOKIE && v) return v
  }
  return null
}

const cookieOptions = (secure: boolean) => ({ httpOnly: true, sameSite: 'lax' as const, secure, path: '/' })

export async function startSession(db: Db, res: Response, userId: string, now: Date, secure: boolean) {
  const token = randomBytes(32).toString('base64url')
  const expires = new Date(now.getTime() + SESSION_DAYS * 86_400_000)
  await db.query('insert into rebound.sessions(token_hash, user_id, expires_at) values ($1,$2,$3)', [sha(token), userId, expires.toISOString()])
  res.cookie(COOKIE, token, { ...cookieOptions(secure), maxAge: SESSION_DAYS * 86_400_000 })
}

export async function endSession(db: Db, req: Request, res: Response, secure: boolean) {
  const token = readCookie(req)
  if (token) await db.query('delete from rebound.sessions where token_hash = $1', [sha(token)])
  res.clearCookie(COOKIE, cookieOptions(secure))
}

export const USER_COLS = `u.id, u.name, u.email, u.exam, u.exam_date::text as "examDate", u.is_demo as "isDemo"`

export async function currentUser(db: Db, req: Request, now: Date): Promise<User | null> {
  const token = readCookie(req)
  if (!token) return null
  const [u] = await db.query<User>(
    `select ${USER_COLS} from rebound.sessions s join rebound.users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > $2`,
    [sha(token), now.toISOString()])
  return u ?? null
}
