import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'
import express, { type NextFunction, type Request, type Response } from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import type { Answers, AttemptRow, Exam, Mistake, QueueItem, Reason, ReviewedQuestion, ReviewResult, Subject, User } from '../shared/types.ts'
import { EXAM_SUBJECTS, REASON_IDS } from '../shared/types.ts'
import { USER_COLS, currentUser, endSession, hashPassword, startSession, verifyPassword } from './auth.ts'
import { QUESTIONS, TESTS, getTest, publicQuestion, summarise, variantFor } from './content/index.ts'
import type { Db } from './db.ts'
import { clearOldDemos, createDemoUser } from './demo.ts'
import { addDays, buildInsights, diagnose, firstSchedule, istDate, marksLost, nextSchedule, optionOrder, sanitiseAnswers, scoreAttempt } from './engine.ts'

export interface AppOptions { db: Db; now?: () => Date; production?: boolean; staticDir?: string; limits?: boolean }

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
const bad = (msg: string) => new HttpError(400, msg)
const notFound = (msg = 'Not found') => new HttpError(404, msg)

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const YMD = /^\d{4}-\d{2}-\d{2}$/
const isDate = (s: unknown): s is string => typeof s === 'string' && YMD.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s
const uuid = (v: unknown) => { if (typeof v !== 'string' || !UUID.test(v)) throw notFound(); return v }
function text(v: unknown, label: string, max: number, required = true) {
  const s = typeof v === 'string' ? v.trim() : ''
  if (required && !s) throw bad(`${label} is required`)
  if (s.length > max) throw bad(`${label} must be at most ${max} characters`)
  return s
}
function int(v: unknown, label: string, min: number, max: number) {
  if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw bad(`${label} must be a whole number from ${min} to ${max}`)
  return v as number
}
const asExam = (v: unknown): Exam => { if (v !== 'JEE' && v !== 'NEET') throw bad('Choose JEE or NEET'); return v }
const asReason = (v: unknown): Reason => { if (!REASON_IDS.includes(v as Reason)) throw bad('Choose why you lost it'); return v as Reason }
function asPhoto(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null
  // Base64 JPEGs start with the FF D8 FF marker, which encodes as "/9j/".
  if (typeof v !== 'string' || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(v)) throw bad('The photo must be a JPEG')
  if (v.length > 600_000) throw bad('The photo is too large')
  return v.slice('data:image/jpeg;base64,'.length)
}

const MISTAKE_COLS = `id, attempt_id as "attemptId", question_id as "questionId", subject, chapter, prompt, notes, reason, reason_why as "reasonWhy",
  marks_lost as "marksLost", skipped, status, stage, review_count as "reviewCount", due_on::text as "dueOn", created_at as "createdAt", photo is not null as "hasPhoto"`
const ATTEMPT_COLS = `id, kind, test_id as "testId", title, status, started_at as "startedAt", submitted_at as "submittedAt", score, max_score as "maxScore"`

// Render sits behind Cloudflare, so req.ip can be a shared edge address. Cloudflare always sets this header itself.
const clientKey = (req: Request) => ipKeyGenerator(req.get('cf-connecting-ip') || req.ip || 'unknown')

export function createApp({ db, now = () => new Date(), production = false, staticDir, limits = true }: AppOptions) {
  const app = express()
  app.set('trust proxy', 1)
  app.disable('x-powered-by')
  app.use(helmet({
    contentSecurityPolicy: { directives: { 'img-src': ["'self'", 'data:', 'blob:'], 'style-src': ["'self'", "'unsafe-inline'"], 'upgrade-insecure-requests': production ? [] : null } },
  }))

  app.get('/healthz', async (_req, res) => {
    try { await db.query('select 1'); res.json({ ok: true }) } catch { res.status(503).json({ ok: false }) }
  })

  const api = express.Router()
  app.use('/api', api)
  api.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  // Cross-site pages cannot send this header without a CORS preflight, which this API never grants.
  api.use((req, _res, next) => {
    if (!['GET', 'HEAD'].includes(req.method) && req.get('x-requested-with') !== 'rebound') throw new HttpError(403, 'Request blocked')
    next()
  })
  api.use(express.json({ limit: '900kb' }))

  const limiter = (windowMin: number, limit: number) => limits
    ? rateLimit({ windowMs: windowMin * 60_000, limit, standardHeaders: true, legacyHeaders: false, keyGenerator: clientKey, message: { error: 'Too many tries. Please wait a few minutes.' } })
    : (_q: Request, _s: Response, n: NextFunction) => n()
  api.use(limiter(1, 240))

  const userOf = (res: Response) => res.locals.user as User
  const auth = async (req: Request, res: Response, next: NextFunction) => {
    const u = await currentUser(db, req, now())
    if (!u) throw new HttpError(401, 'Please sign in')
    res.locals.user = u
    next()
  }

  // ---------- accounts ----------
  api.post('/auth/signup', limiter(15, 20), async (req, res) => {
    const name = text(req.body?.name, 'Name', 60)
    const email = text(req.body?.email, 'Email', 200).toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Enter a valid email')
    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    if (password.length < 8 || password.length > 200) throw bad('Password must be 8 to 200 characters')
    const exam = asExam(req.body?.exam)
    const [u] = await db.query<{ id: string }>(
      `insert into rebound.users(name, email, password_hash, exam) values ($1,$2,$3,$4) on conflict (email) do nothing returning id`,
      [name, email, await hashPassword(password), exam])
    if (!u) throw new HttpError(409, 'That email already has an account. Sign in instead.')
    await startSession(db, res, u.id, now(), production)
    res.status(201).json({ ok: true })
  })
  api.post('/auth/login', limiter(15, 20), async (req, res) => {
    const email = text(req.body?.email, 'Email', 200).toLowerCase()
    const password = typeof req.body?.password === 'string' ? req.body.password.slice(0, 200) : ''
    const [u] = await db.query<{ id: string; password_hash: string | null }>('select id, password_hash from rebound.users where email = $1', [email])
    if (!(await verifyPassword(password, u?.password_hash ?? null))) throw new HttpError(401, 'Wrong email or password')
    await startSession(db, res, u.id, now(), production)
    res.json({ ok: true })
  })
  api.post('/auth/demo', limiter(60, 30), async (_req, res) => {
    const id = await createDemoUser(db, now())
    await startSession(db, res, id, now(), production)
    res.status(201).json({ ok: true })
    // After responding, so nobody waits for housekeeping.
    clearOldDemos(db, now()).catch(err => console.error('demo cleanup failed:', err.message))
  })
  api.post('/auth/logout', async (req, res) => { await endSession(db, req, res, production); res.json({ ok: true }) })
  api.get('/me', async (req, res) => { res.json({ user: await currentUser(db, req, now()) }) })
  api.patch('/me', auth, async (req, res) => {
    const name = text(req.body?.name, 'Name', 60)
    const exam = asExam(req.body?.exam)
    const examDate = req.body?.examDate || null
    if (examDate !== null && !isDate(examDate)) throw bad('Enter a valid exam date')
    const [u] = await db.query<User>(`update rebound.users u set name=$2, exam=$3, exam_date=$4 where id=$1 returning ${USER_COLS}`, [userOf(res).id, name, exam, examDate])
    res.json({ user: u })
  })
  api.delete('/me', auth, async (req, res) => {
    await endSession(db, req, res, production)
    await db.query('delete from rebound.users where id=$1', [userOf(res).id])
    res.json({ ok: true })
  })

  // ---------- mocks ----------
  api.get('/tests', auth, (_req, res) => { res.json({ tests: TESTS.map(summarise) }) })

  api.get('/attempts', auth, async (_req, res) => {
    const attempts = await db.query<AttemptRow & { untagged: number; lost: number }>(
      `select a.*, coalesce(m.untagged,0)::int as untagged, coalesce(m.lost,0)::int as lost
       from (select ${ATTEMPT_COLS} from rebound.attempts where user_id=$1) a
       left join (select attempt_id, count(*) filter (where status='untagged') as untagged, sum(marks_lost) as lost from rebound.mistakes where user_id=$1 group by 1) m
         on m.attempt_id = a.id
       order by a."startedAt" desc limit 100`, [userOf(res).id])
    res.json({ attempts })
  })

  api.post('/attempts', auth, async (req, res) => {
    const test = getTest(String(req.body?.testId))
    if (!test) throw notFound('That mock does not exist')
    const [a] = await db.query<{ id: string }>(
      `insert into rebound.attempts(user_id, kind, test_id, title, status, started_at, max_score) values ($1,'mock',$2,$3,'in_progress',$4,$5) returning id`,
      [userOf(res).id, test.id, test.title, now().toISOString(), summarise(test).max])
    res.status(201).json({ id: a.id })
  })

  async function loadAttempt(d: Db, userId: string, id: string, lock = false) {
    const [a] = await d.query<AttemptRow & { answers: Answers }>(
      `select ${ATTEMPT_COLS}, answers from rebound.attempts where id=$1 and user_id=$2 ${lock ? 'for update' : ''}`, [id, userId])
    if (!a) throw notFound('That mock does not exist')
    return a
  }

  api.get('/attempts/:id', auth, async (req, res) => {
    const { answers, ...attempt } = await loadAttempt(db, userOf(res).id, uuid(req.params.id))
    const test = attempt.testId ? getTest(attempt.testId) : undefined
    const questions = (test?.qids ?? []).map(id => QUESTIONS.get(id)!)
    if (attempt.status === 'in_progress') {
      const endsAt = new Date(new Date(attempt.startedAt).getTime() + test!.minutes * 60_000)
      return void res.json({ attempt, questions: questions.map(publicQuestion), remainingMs: Math.max(0, endsAt.getTime() - now().getTime()) })
    }
    const mistakes = await db.query<Mistake>(`select ${MISTAKE_COLS} from rebound.mistakes where attempt_id=$1 and user_id=$2 order by created_at, id`, [attempt.id, userOf(res).id])
    const reviewed: ReviewedQuestion[] = questions.map(q => ({
      ...publicQuestion(q), choice: answers[q.id]?.choice ?? null, correct: q.a, solution: q.s, ms: answers[q.id]?.ms ?? 0,
      mistake: mistakes.find(m => m.questionId === q.id) ?? null,
    }))
    res.json({ attempt, reviewed, mistakes })
  })

  api.post('/attempts/:id/submit', auth, async (req, res) => {
    const id = uuid(req.params.id)
    const userId = userOf(res).id
    await db.tx(async t => {
      const a = await loadAttempt(t, userId, id, true)
      if (a.status === 'submitted') return // a retry or a second tab: the first submission stands
      const test = getTest(a.testId!)!
      const limitMs = test.minutes * 60_000
      const answers = sanitiseAnswers(req.body?.answers, test.qids, limitMs)
      const questions = test.qids.map(q => QUESTIONS.get(q)!)
      await t.query(`update rebound.attempts set status='submitted', submitted_at=$2, answers=$3::jsonb, score=$4 where id=$1`,
        [id, now().toISOString(), JSON.stringify(answers), scoreAttempt(questions, answers)])
      const rows = questions.filter(q => answers[q.id].choice !== q.a).map(q => {
        const { reason, why } = diagnose(q, answers[q.id], limitMs / questions.length)
        return { question_id: q.id, subject: q.subject, chapter: q.chapter, prompt: q.q, reason, reason_why: why, marks_lost: marksLost(answers[q.id].choice), skipped: answers[q.id].choice === null }
      })
      await t.query(
        `insert into rebound.mistakes(user_id, attempt_id, question_id, subject, chapter, prompt, reason, reason_why, marks_lost, skipped, status, created_at)
         select $1, $2, x.question_id, x.subject, x.chapter, x.prompt, x.reason, x.reason_why, x.marks_lost, x.skipped, 'untagged', $4
         from jsonb_to_recordset($3::jsonb) as x(question_id text, subject text, chapter text, prompt text, reason text, reason_why text, marks_lost int, skipped boolean)`,
        [userId, id, JSON.stringify(rows), now().toISOString()])
    })
    res.json({ ok: true })
  })

  /** The student confirms or changes each suggested reason; this is what puts mistakes into the queue. */
  api.post('/attempts/:id/confirm', auth, async (req, res) => {
    const id = uuid(req.params.id)
    const userId = userOf(res).id
    const reasons = (req.body?.reasons ?? {}) as Record<string, unknown>
    const today = istDate(now())
    const confirmed = await db.tx(async t => {
      await loadAttempt(t, userId, id, true)
      const rows = await t.query<{ id: string; questionId: string | null; reason: Reason }>(
        `select id, question_id as "questionId", reason from rebound.mistakes where attempt_id=$1 and user_id=$2 and status='untagged'`, [id, userId])
      if (!rows.length) return 0
      const updates = rows.map(m => {
        const reason = Object.hasOwn(reasons, m.id) ? asReason(reasons[m.id]) : m.reason
        return { id: m.id, reason, due_on: firstSchedule(reason, today).dueOn }
      })
      // The same question lost again in a later mock restarts its recovery, so drop the older queue entry.
      await t.query(`update rebound.mistakes set status='superseded', due_on=null where user_id=$1 and status='open' and question_id = any($2::text[])`,
        [userId, rows.map(r => r.questionId).filter(Boolean)])
      await t.query(
        `update rebound.mistakes m set reason=x.reason, status='open', stage=0, due_on=x.due_on
         from jsonb_to_recordset($1::jsonb) as x(id uuid, reason text, due_on date) where m.id=x.id`, [JSON.stringify(updates)])
      return rows.length
    })
    res.json({ confirmed })
  })

  api.delete('/attempts/:id', auth, async (req, res) => {
    const rows = await db.query('delete from rebound.attempts where id=$1 and user_id=$2 returning id', [uuid(req.params.id), userOf(res).id])
    if (!rows.length) throw notFound()
    res.json({ ok: true })
  })

  api.post('/paper', auth, async (req, res) => {
    const title = text(req.body?.title, 'Mock name', 80)
    const max = int(req.body?.max, 'Maximum marks', 1, 1000)
    const score = int(req.body?.score, 'Score', -max, max)
    const takenOn = req.body?.takenOn
    if (!isDate(takenOn) || takenOn > istDate(now())) throw bad('Enter the date you took it')
    const [a] = await db.query<{ id: string }>(
      `insert into rebound.attempts(user_id, kind, title, status, started_at, submitted_at, score, max_score) values ($1,'paper',$2,'submitted',$3,$3,$4,$5) returning id`,
      [userOf(res).id, title, takenOn + 'T12:00:00+05:30', score, max])
    res.status(201).json({ id: a.id })
  })

  // ---------- mistakes ----------
  api.get('/mistakes', auth, async (_req, res) => {
    const mistakes = await db.query<Mistake>(`select ${MISTAKE_COLS} from rebound.mistakes where user_id=$1 and status in ('open','fixed') order by created_at desc, id limit 500`, [userOf(res).id])
    res.json({ mistakes })
  })

  api.post('/mistakes', auth, async (req, res) => {
    const user = userOf(res)
    const b = req.body ?? {}
    const subject = b.subject as Subject
    if (!EXAM_SUBJECTS[user.exam].includes(subject)) throw bad('Choose a subject')
    const attemptId = b.attemptId ? uuid(b.attemptId) : null
    if (attemptId) {
      const a = await loadAttempt(db, user.id, attemptId)
      if (a.kind !== 'paper') throw bad('Mistakes can only be added to a paper mock')
    }
    const reason = asReason(b.reason)
    const skipped = b.skipped === true
    const [m] = await db.query<Mistake>(
      `insert into rebound.mistakes(user_id, attempt_id, subject, chapter, prompt, notes, reason, marks_lost, skipped, status, due_on, photo, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'open',$10,$11,$12) returning ${MISTAKE_COLS}`,
      [user.id, attemptId, subject, text(b.chapter, 'Chapter', 60), text(b.prompt, 'The question', 1000), text(b.notes, 'Notes', 1000, false), reason,
        marksLost(skipped ? null : 0), skipped, firstSchedule(reason, istDate(now())).dueOn, asPhoto(b.photo), now().toISOString()])
    res.status(201).json({ mistake: m })
  })

  api.delete('/mistakes/:id', auth, async (req, res) => {
    const rows = await db.query('delete from rebound.mistakes where id=$1 and user_id=$2 returning id', [uuid(req.params.id), userOf(res).id])
    if (!rows.length) throw notFound()
    res.json({ ok: true })
  })

  api.get('/mistakes/:id/photo', auth, async (req, res) => {
    const [m] = await db.query<{ photo: string | null }>('select photo from rebound.mistakes where id=$1 and user_id=$2', [uuid(req.params.id), userOf(res).id])
    if (!m?.photo) throw notFound()
    res.type('image/jpeg').send(Buffer.from(m.photo, 'base64'))
  })

  // ---------- fix queue ----------
  const orderSeed = (m: { id: string; reviewCount: number }) => `${m.id}:${m.reviewCount}`

  api.get('/queue', auth, async (req, res) => {
    const today = istDate(now())
    const open = await db.query<Mistake>(`select ${MISTAKE_COLS} from rebound.mistakes where user_id=$1 and status='open' order by due_on, marks_lost desc, created_at, id`, [userOf(res).id])
    const ahead = req.query.ahead === '1'
    const items: QueueItem[] = open.filter(m => ahead || m.dueOn! <= today).slice(0, 20).map(mistake => {
      const q = mistake.questionId ? QUESTIONS.get(mistake.questionId) : undefined
      const early = mistake.dueOn! > today
      if (!q) return { mistake, question: null, early }
      const { variant, isTwin } = variantFor(q, mistake.reviewCount)
      return { mistake, question: { q: variant.q, options: optionOrder(orderSeed(mistake)).map(i => variant.o[i]), isTwin }, early }
    })
    const later = open.filter(m => m.dueOn! > today)
    const week = Array.from({ length: 7 }, (_, i) => {
      const day = addDays(today, i)
      return { day, count: open.filter(m => (i === 0 ? m.dueOn! <= day : m.dueOn === day)).length }
    })
    res.json({ items, later: later.length, nextDue: later[0]?.dueOn ?? null, week })
  })

  api.post('/mistakes/:id/review', auth, async (req, res) => {
    const id = uuid(req.params.id)
    const userId = userOf(res).id
    const today = istDate(now())
    const result = await db.tx(async (t): Promise<ReviewResult> => {
      const [m] = await t.query<Mistake>(`select ${MISTAKE_COLS} from rebound.mistakes where id=$1 and user_id=$2 for update`, [id, userId])
      if (!m) throw notFound()
      if (m.status !== 'open' || req.body?.round !== m.reviewCount) throw new HttpError(409, 'This re-attempt was already recorded')
      const q = m.questionId ? QUESTIONS.get(m.questionId) : undefined
      let correct: boolean
      let correctOption: number | null = null
      let solution = m.notes
      if (q) {
        const choice = int(req.body?.choice, 'Option', 0, 3)
        const { variant } = variantFor(q, m.reviewCount)
        correctOption = optionOrder(orderSeed(m)).indexOf(variant.a)
        correct = choice === correctOption
        solution = variant.s
      } else {
        if (typeof req.body?.gotIt !== 'boolean') throw bad('Say whether you got it')
        correct = req.body.gotIt
      }
      const s = nextSchedule(m.stage, m.dueOn!, correct, today)
      await t.query('update rebound.mistakes set stage=$2, due_on=$3, status=$4, review_count=review_count+1 where id=$1', [id, s.stage, s.dueOn, s.status])
      await t.query('insert into rebound.reviews(user_id, mistake_id, correct, early, day) values ($1,$2,$3,$4,$5)', [userId, id, correct, s.early, today])
      return { correct, early: s.early, status: s.status, stage: s.stage, dueOn: s.dueOn, correctOption, solution }
    })
    res.json(result)
  })

  // ---------- insights and sharing ----------
  async function insightsFor(userId: string) {
    const [mistakes, attempts, reviews] = await Promise.all([
      db.query<Mistake>(`select ${MISTAKE_COLS} from rebound.mistakes where user_id=$1`, [userId]),
      db.query<{ title: string; at: Date; score: number; max: number }>(
        `select title, submitted_at as at, score, max_score as max from rebound.attempts where user_id=$1 and status='submitted' order by submitted_at desc limit 20`, [userId]),
      db.query<{ day: string; correct: boolean }>('select day::text as day, correct from rebound.reviews where user_id=$1', [userId]),
    ])
    return buildInsights({
      mistakes, reviews, today: istDate(now()),
      attempts: attempts.reverse().map(a => ({ title: a.title, date: istDate(new Date(a.at)), score: a.score, max: a.max })),
    })
  }
  api.get('/insights', auth, async (_req, res) => { res.json({ insights: await insightsFor(userOf(res).id) }) })

  api.get('/share', auth, async (_req, res) => {
    const [s] = await db.query<{ token: string }>('select token from rebound.shares where user_id=$1', [userOf(res).id])
    res.json({ token: s?.token ?? null })
  })
  api.post('/share', auth, async (_req, res) => {
    const [s] = await db.query<{ token: string }>(
      `insert into rebound.shares(token, user_id) values ($1,$2) on conflict (user_id) do update set user_id = excluded.user_id returning token`,
      [randomBytes(18).toString('base64url'), userOf(res).id])
    res.json({ token: s.token })
  })
  api.delete('/share', auth, async (_req, res) => {
    await db.query('delete from rebound.shares where user_id=$1', [userOf(res).id])
    res.json({ ok: true })
  })
  api.get('/report/:token', async (req, res) => {
    const [u] = await db.query<{ id: string; name: string; exam: Exam; examDate: string | null }>(
      `select u.id, u.name, u.exam, u.exam_date::text as "examDate" from rebound.shares s join rebound.users u on u.id=s.user_id where s.token=$1`, [req.params.token])
    if (!u) throw notFound('This report link has been turned off')
    res.json({ name: u.name, exam: u.exam, examDate: u.examDate, insights: await insightsFor(u.id) })
  })

  api.use((_req, _res, next) => next(notFound()))

  // ---------- web client ----------
  if (staticDir && existsSync(staticDir)) {
    app.use('/assets', express.static(path.join(staticDir, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }))
    app.use(express.static(staticDir, { index: false }))
    app.get('/{*any}', (_req, res) => { res.set('Cache-Control', 'no-cache').sendFile('index.html', { root: staticDir }) })
  }

  app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err)
    const status = err.status ?? 500
    if (status >= 500) console.error(err)
    const message = err.type === 'entity.too.large' ? 'That is too large to upload' : status >= 500 ? 'Something went wrong. Please try again.' : err.message
    res.status(status).json({ error: message })
  })
  return app
}
