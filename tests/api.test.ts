// Runs the real HTTP app against a real (in-process) Postgres, with a clock the tests can move.
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { QUESTIONS } from '../server/content/index.ts'
import { type Db, memoryDb, migrate } from '../server/db.ts'
import { istDate } from '../server/engine.ts'
import type { Mistake, QueueItem } from '../shared/types.ts'

let db: Db
let clock = new Date('2026-12-02T06:00:00Z')
let app: ReturnType<typeof createApp>
const later = (days: number) => { clock = new Date(clock.getTime() + days * 86_400_000) }

beforeAll(async () => {
  db = await memoryDb()
  await migrate(db)
  app = createApp({ db, now: () => clock, limits: false })
})
afterAll(() => db.close())
beforeEach(() => { clock = new Date('2026-12-02T06:00:00Z') })

const agent = () => request.agent(app).set('x-requested-with', 'rebound')
let n = 0
async function student(exam = 'JEE') {
  const a = agent()
  await a.post('/api/auth/signup').send({ name: 'Asha', email: `s${++n}@example.com`, password: 'correct horse', exam }).expect(201)
  return a
}
type Agent = Awaited<ReturnType<typeof student>>

/** Sits JEE Quick 6: jp1 and jp3 wrong, jc1 blank, the rest right. */
async function sitMock(a: Agent) {
  const { body: { id } } = await a.post('/api/attempts').send({ testId: 'jee-quick' }).expect(201)
  const answers = {
    jp1: { choice: 0, ms: 60_000 }, jp3: { choice: 3, ms: 60_000 }, jc1: { choice: null, ms: 0 },
    ...Object.fromEntries(['jc2', 'jm1', 'jm3'].map(q => [q, { choice: QUESTIONS.get(q)!.a, ms: 40_000 }])),
  }
  await a.post(`/api/attempts/${id}/submit`).send({ answers }).expect(200)
  return { id: id as string, answers }
}
const queue = async (a: Agent, ahead = false): Promise<QueueItem[]> => (await a.get(`/api/queue${ahead ? '?ahead=1' : ''}`).expect(200)).body.items
/** Which displayed option is right for this queue item? Found from the answer key, as a student who knows it would. */
function rightOption(it: QueueItem) {
  const q = QUESTIONS.get(it.mistake.questionId!)!
  const v = it.question!.isTwin ? q.twin : q
  return it.question!.options.indexOf(v.o[v.a])
}

describe('accounts', () => {
  it('signs up, stays signed in, signs out and signs back in', async () => {
    const a = await student()
    expect((await a.get('/api/me')).body.user).toMatchObject({ name: 'Asha', exam: 'JEE', isDemo: false })
    await a.post('/api/auth/logout').expect(200)
    expect((await a.get('/api/me')).body.user).toBeNull()
    await a.get('/api/queue').expect(401)
    await a.post('/api/auth/login').send({ email: `S${n}@Example.com`, password: 'correct horse' }).expect(200)
    await a.get('/api/queue').expect(200)
  })
  it('rejects wrong passwords, unknown emails and duplicates', async () => {
    await student()
    const email = `s${n}@example.com`
    await agent().post('/api/auth/login').send({ email, password: 'nope nope' }).expect(401)
    await agent().post('/api/auth/login').send({ email: 'ghost@example.com', password: 'nope nope' }).expect(401)
    await agent().post('/api/auth/login').send({ email }).expect(401)
    await agent().post('/api/auth/signup').send({ name: 'B', email, password: 'another pass', exam: 'NEET' }).expect(409)
  })
  it('validates sign-up fields', async () => {
    const ok = { name: 'A', email: 'v@example.com', password: '12345678', exam: 'JEE' }
    for (const patch of [{ name: ' ' }, { email: 'nope' }, { password: 'short' }, { exam: 'CAT' }]) await agent().post('/api/auth/signup').send({ ...ok, ...patch }).expect(400)
  })
  it('blocks state changes from other sites', async () => {
    await request(app).post('/api/auth/demo').expect(403)
  })
  it('expires sessions', async () => {
    const a = await student()
    later(31)
    expect((await a.get('/api/me')).body.user).toBeNull()
  })
  it('updates the profile and deletes everything on request', async () => {
    const a = await student()
    await a.patch('/api/me').send({ name: 'New', exam: 'NEET', examDate: '2027-05-02' }).expect(200)
    expect((await a.get('/api/me')).body.user).toMatchObject({ name: 'New', exam: 'NEET', examDate: '2027-05-02' })
    await a.patch('/api/me').send({ name: 'New', exam: 'NEET', examDate: '2027-02-31' }).expect(400)
    await a.delete('/api/me').expect(200)
    await a.get('/api/queue').expect(401)
    expect(await db.query('select 1 from rebound.users where email=$1', [`s${n}@example.com`])).toHaveLength(0)
  })
})

describe('mock to queue', () => {
  it('hides answers until the mock is submitted', async () => {
    const a = await student()
    const { body: { id } } = await a.post('/api/attempts').send({ testId: 'jee-quick' })
    const { body } = await a.get(`/api/attempts/${id}`).expect(200)
    expect(body.questions).toHaveLength(6)
    expect(body.remainingMs).toBe(600_000)
    expect(JSON.stringify(body)).not.toMatch(/"(solution|correct|traps|twin|s|a)":/)
  })
  it('grades on the server and suggests a reason for each lost question', async () => {
    const a = await student()
    const { id } = await sitMock(a)
    const { body } = await a.get(`/api/attempts/${id}`)
    expect(body.attempt).toMatchObject({ status: 'submitted', score: 3 * 4 - 2, maxScore: 24 })
    const reasons = Object.fromEntries(body.mistakes.map((m: Mistake) => [m.questionId, m.reason]))
    expect(reasons).toEqual({ jp1: 'misread', jp3: 'calc', jc1: 'time' })
    expect(await queue(a, true)).toHaveLength(0) // nothing is queued before the student confirms
  })
  it('keeps the first submission when it is sent twice', async () => {
    const a = await student()
    const { id, answers } = await sitMock(a)
    await a.post(`/api/attempts/${id}/submit`).send({ answers: { ...answers, jp1: { choice: 1, ms: 1 } } }).expect(200)
    const { body } = await a.get(`/api/attempts/${id}`)
    expect(body.attempt.score).toBe(10)
    expect(body.mistakes).toHaveLength(3)
  })
  it('queues confirmed mistakes with the reasons the student chose', async () => {
    const a = await student()
    const { id } = await sitMock(a)
    const { body } = await a.get(`/api/attempts/${id}`)
    const jc1 = body.mistakes.find((m: Mistake) => m.questionId === 'jc1')
    await a.post(`/api/attempts/${id}/confirm`).send({ reasons: { [jc1.id]: 'nonsense' } }).expect(400)
    expect((await a.post(`/api/attempts/${id}/confirm`).send({ reasons: { [jc1.id]: 'concept' } })).body.confirmed).toBe(3)
    expect((await a.post(`/api/attempts/${id}/confirm`).send({})).body.confirmed).toBe(0)
    expect((await queue(a)).map(i => i.mistake.questionId).sort()).toEqual(['jp1', 'jp3']) // the concept gap waits a day
    later(1)
    expect(await queue(a)).toHaveLength(3)
  })
  it('replaces the queue entry when the same question is lost again', async () => {
    const a = await student()
    for (let i = 0; i < 2; i++) { const { id } = await sitMock(a); await a.post(`/api/attempts/${id}/confirm`).send({}) }
    expect(await queue(a, true)).toHaveLength(3)
    expect((await a.get('/api/insights')).body.insights.totalLost).toBe(28) // both mocks still count as marks lost
  })
  it('deletes a mock together with its mistakes', async () => {
    const a = await student()
    const { id } = await sitMock(a)
    await a.delete(`/api/attempts/${id}`).expect(200)
    expect((await a.get('/api/attempts')).body.attempts).toHaveLength(0)
    expect((await a.get('/api/insights')).body.insights.untagged).toBe(0)
  })
  it('reports unknown mocks and malformed ids as not found', async () => {
    const a = await student()
    await a.post('/api/attempts').send({ testId: 'nope' }).expect(404)
    await a.get('/api/attempts/not-a-uuid').expect(404)
    await a.get('/api/nothing-here').expect(404)
  })
})

describe('re-attempts', () => {
  async function ready() {
    const a = await student()
    const { id } = await sitMock(a)
    await a.post(`/api/attempts/${id}/confirm`).send({})
    return a
  }
  const find = async (a: Agent, qid: string, ahead = false) => (await queue(a, ahead)).find(i => i.mistake.questionId === qid)

  it('serves a twin question first, without revealing the answer', async () => {
    const a = await ready()
    const it = (await find(a, 'jp1'))!
    expect(it.question).toMatchObject({ isTwin: true, q: QUESTIONS.get('jp1')!.twin.q })
    expect(JSON.stringify(it.question)).not.toContain('T = 2u')
  })
  it('fixes a mistake after four on-time correct answers and counts the marks as recovered', async () => {
    const a = await ready()
    const twins: boolean[] = []
    for (const gap of [1, 3, 7, 0]) {
      const it = (await find(a, 'jp1'))!
      twins.push(it.question!.isTwin)
      const r = await a.post(`/api/mistakes/${it.mistake.id}/review`).send({ round: it.mistake.reviewCount, choice: rightOption(it) }).expect(200)
      expect(r.body.correct).toBe(true)
      expect(await find(a, 'jp1')).toBeUndefined()
      later(gap)
    }
    expect(twins).toEqual([true, false, true, false])
    expect((await a.get('/api/insights')).body.insights).toMatchObject({ fixed: 1, recovered: 5 })
  })
  it('sends a wrong re-attempt back to tomorrow and shows the solution', async () => {
    const a = await ready()
    const it = (await find(a, 'jp1'))!
    const right = rightOption(it)
    const { body } = await a.post(`/api/mistakes/${it.mistake.id}/review`).send({ round: 0, choice: (right + 1) % 4 })
    expect(body).toMatchObject({ correct: false, stage: 0, dueOn: '2026-12-03', correctOption: right, solution: QUESTIONS.get('jp1')!.twin.s })
  })
  it('counts a double click once', async () => {
    const a = await ready()
    const it = (await find(a, 'jp1'))!
    const send = () => a.post(`/api/mistakes/${it.mistake.id}/review`).send({ round: 0, choice: rightOption(it) })
    const codes = (await Promise.all([send(), send()])).map(r => r.status).sort()
    expect(codes).toEqual([200, 409])
    expect((await find(a, 'jp1', true))!.mistake.stage).toBe(1)
  })
  it('gives no progress for practising ahead', async () => {
    const a = await ready()
    for (let round = 0; round < 2; round++) {
      const it = (await find(a, 'jp1', true))!
      const { body } = await a.post(`/api/mistakes/${it.mistake.id}/review`).send({ round, choice: rightOption(it) })
      expect(body).toMatchObject({ stage: 1, early: round === 1, dueOn: '2026-12-03' })
    }
  })
  it('rejects an option that does not exist', async () => {
    const a = await ready()
    const it = (await find(a, 'jp1'))!
    await a.post(`/api/mistakes/${it.mistake.id}/review`).send({ round: 0, choice: 7 }).expect(400)
  })
})

describe('paper mocks', () => {
  const photo = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]).toString('base64')
  const mistake = { subject: 'Maths', chapter: 'Vectors', prompt: 'Scalar triple product sign', reason: 'calc' }

  it('logs a score, adds a mistake with a photo, and self-grades it', async () => {
    const a = await student()
    const { body: { id } } = await a.post('/api/paper').send({ title: 'AITS 4', score: 140, max: 300, takenOn: '2026-12-01' }).expect(201)
    const { body: { mistake: m } } = await a.post('/api/mistakes').send({ ...mistake, attemptId: id, photo, notes: 'Cyclic order' }).expect(201)
    expect(m).toMatchObject({ hasPhoto: true, marksLost: 5, status: 'open' })
    const img = await a.get(`/api/mistakes/${m.id}/photo`).expect(200)
    expect(img.headers['content-type']).toBe('image/jpeg')
    const [it] = await queue(a)
    expect(it.question).toBeNull()
    await a.post(`/api/mistakes/${m.id}/review`).send({ round: 0 }).expect(400)
    expect((await a.post(`/api/mistakes/${m.id}/review`).send({ round: 0, gotIt: true })).body).toMatchObject({ stage: 1, solution: 'Cyclic order' })
    expect((await a.get('/api/insights')).body.insights.trend).toMatchObject([{ title: 'AITS 4', date: '2026-12-01', pct: 47 }])
  })
  it('validates scores, dates, subjects and photos', async () => {
    const a = await student()
    const paper = { title: 'T', score: 10, max: 300, takenOn: '2026-12-01' }
    for (const p of [{ score: 301 }, { score: 1.5 }, { takenOn: '2026-12-03' }, { takenOn: 'x' }, { title: '' }]) await a.post('/api/paper').send({ ...paper, ...p }).expect(400)
    for (const p of [{ subject: 'Biology' }, { reason: 'x' }, { prompt: '' }, { photo: 'data:text/html;base64,PGI+' }, { photo: 'data:image/jpeg;base64,PHNjcmlwdD4=' }]) await a.post('/api/mistakes').send({ ...mistake, ...p }).expect(400)
    const { id } = await sitMock(a)
    await a.post('/api/mistakes').send({ ...mistake, attemptId: id }).expect(400)
  })
})

describe('privacy', () => {
  it('keeps students out of each other’s data', async () => {
    const [a, b] = [await student(), await student()]
    const { id } = await sitMock(a)
    await a.post(`/api/attempts/${id}/confirm`).send({})
    const [it] = await queue(a)
    await b.get(`/api/attempts/${id}`).expect(404)
    await b.post(`/api/attempts/${id}/submit`).send({}).expect(404)
    await b.post(`/api/attempts/${id}/confirm`).send({}).expect(404)
    await b.delete(`/api/attempts/${id}`).expect(404)
    await b.post(`/api/mistakes/${it.mistake.id}/review`).send({ round: 0, choice: 0 }).expect(404)
    await b.delete(`/api/mistakes/${it.mistake.id}`).expect(404)
    await b.get(`/api/mistakes/${it.mistake.id}/photo`).expect(404)
  })
  it('shares a read-only report by link and turns it off again', async () => {
    const a = await student()
    const { body: { token } } = await a.post('/api/share').expect(200)
    expect((await a.post('/api/share')).body.token).toBe(token)
    const { body } = await request(app).get(`/api/report/${token}`).expect(200)
    expect(body.name).toBe('Asha')
    expect(JSON.stringify(body)).not.toContain('@example.com')
    await a.delete('/api/share').expect(200)
    await request(app).get(`/api/report/${token}`).expect(404)
  })
})

describe('demo', () => {
  it('opens a populated private sandbox with work due today', async () => {
    const a = agent()
    await a.post('/api/auth/demo').expect(201)
    const { insights } = (await a.get('/api/insights')).body
    expect(insights).toMatchObject({ fixed: 3, recovered: 15, untagged: 0, streak: 6 })
    expect(insights.due).toBeGreaterThanOrEqual(5)
    expect(insights.trend.map((t: { pct: number }) => t.pct)).toEqual([37, 44, 50])
    expect((await queue(a)).every(i => i.mistake.dueOn! <= istDate(clock))).toBe(true)
    const b = agent()
    await b.post('/api/auth/demo').expect(201)
    expect((await b.get('/api/me')).body.user.id).not.toBe((await a.get('/api/me')).body.user.id)
  })
  it('cleans up old sandboxes but never real accounts', async () => {
    const real = await student()
    const old = agent()
    await old.post('/api/auth/demo')
    later(4)
    await agent().post('/api/auth/demo').expect(201)
    await expect.poll(async () => (await old.get('/api/me')).body.user).toBeNull()
    expect((await real.get('/api/me')).body.user).not.toBeNull()
  })
})

describe('platform', () => {
  it('reports health and can migrate twice', async () => {
    await migrate(db)
    await request(app).get('/healthz').expect(200, { ok: true })
  })
  it('answers broken JSON with a clear 400', async () => {
    await agent().post('/api/auth/login').set('content-type', 'application/json').send('{oops').expect(400)
  })
})
