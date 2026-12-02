// Creates a private sandbox account with three weeks of realistic history, so the product can be judged in one click.
import type { Reason, Subject } from '../shared/types.ts'
import { QUESTIONS } from './content/index.ts'
import type { Db } from './db.ts'
import { addDays, istDate } from './engine.ts'

const PAPERS = [
  { title: 'Full mock 1 (paper)', ago: 20, score: 112 },
  { title: 'Full mock 2 (paper)', ago: 13, score: 131 },
  { title: 'Full mock 3 (paper)', ago: 6, score: 149 },
]

type Seed = {
  paper: 0 | 1 | 2; reason: Reason; status: 'open' | 'fixed'; stage: number; due?: number
  q?: string; subject?: Subject; chapter?: string; prompt?: string; notes?: string; skipped?: boolean
  /** days ago of each past re-attempt; a negative sign marks a wrong one */
  reviews?: number[]
}

const SEEDS: Seed[] = [
  { paper: 0, q: 'jm1', reason: 'calc', status: 'fixed', stage: 4, reviews: [20, 19, 16, 9] },
  { paper: 0, q: 'jp2', reason: 'calc', status: 'fixed', stage: 4, reviews: [19, 18, 15, 8] },
  { paper: 0, q: 'jc2', reason: 'misread', status: 'fixed', stage: 4, reviews: [20, 18, 15, 5] },
  { paper: 0, q: 'jp4', reason: 'concept', status: 'open', stage: 2, due: 0, reviews: [-19, 10, 6, 3] },
  { paper: 0, subject: 'Maths', chapter: 'Definite integrals', prompt: 'Integral of |x − 1| from 0 to 3: forgot to split at x = 1.', notes: 'Split: ½ from 0 to 1, plus 2 from 1 to 3. Answer 5/2.', reason: 'concept', status: 'open', stage: 1, due: 2, reviews: [-12, 1] },
  { paper: 1, q: 'jm2', reason: 'recall', status: 'open', stage: 2, due: 0, reviews: [13, 12, 3] },
  { paper: 1, q: 'jp1', reason: 'misread', status: 'open', stage: 3, due: 1, reviews: [13, 12, 6] },
  { paper: 1, q: 'jc3', reason: 'concept', status: 'open', stage: 1, due: 0, reviews: [-12, 2] },
  { paper: 1, subject: 'Physics', chapter: 'Kinematics', prompt: 'River–boat question: used ground speed in place of speed relative to water.', notes: 'Write v(boat, ground) = v(boat, water) + v(water, ground) first.', reason: 'concept', status: 'open', stage: 0, due: 0 },
  { paper: 1, subject: 'Chemistry', chapter: 'Thermodynamics', prompt: 'ΔG = ΔH − TΔS with ΔS given in J: did not convert to kJ.', notes: 'Match the units of ΔH and TΔS before subtracting.', reason: 'calc', status: 'open', stage: 2, due: 1, reviews: [13, 12, 2] },
  { paper: 2, q: 'jm4', reason: 'recall', status: 'open', stage: 1, due: 0, reviews: [1] },
  { paper: 2, q: 'jc4', reason: 'guess', status: 'open', stage: 0, due: 0 },
  { paper: 2, q: 'jm3', reason: 'misread', status: 'open', stage: 2, due: 3, reviews: [5, 4, 1] },
  { paper: 2, subject: 'Maths', chapter: 'Vectors', prompt: 'Last two questions of the section, not reached.', notes: 'Spent 9 minutes on one integral. Move on after 3.', reason: 'time', status: 'open', stage: 1, due: 2, skipped: true, reviews: [1] },
  { paper: 2, subject: 'Physics', chapter: 'Kinematics', prompt: 'Asked for displacement, marked distance.', notes: 'Underline the quantity asked.', reason: 'misread', status: 'open', stage: 1, due: 1, reviews: [2] },
]

/** Sandboxes are disposable: anything older than three days goes. */
export const clearOldDemos = (db: Db, now: Date) =>
  db.query('delete from rebound.users where is_demo and created_at < $1', [new Date(now.getTime() - 3 * 86_400_000).toISOString()])

export async function createDemoUser(db: Db, now: Date): Promise<string> {
  const today = istDate(now)
  const at = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86_400_000).toISOString()
  const userId = crypto.randomUUID()
  const papers = PAPERS.map(p => ({ id: crypto.randomUUID(), title: p.title, at: at(p.ago), score: p.score }))
  const mistakes = SEEDS.map(s => {
    const q = s.q ? QUESTIONS.get(s.q)! : null
    return {
      id: crypto.randomUUID(), attempt_id: papers[s.paper].id, question_id: q?.id ?? null,
      subject: q?.subject ?? s.subject, chapter: q?.chapter ?? s.chapter, prompt: q?.q ?? s.prompt, notes: s.notes ?? '',
      reason: s.reason, marks_lost: s.skipped ? 4 : 5, skipped: !!s.skipped, status: s.status, stage: s.stage,
      review_count: s.reviews?.length ?? 0, due_on: s.status === 'open' ? addDays(today, s.due!) : null, at: papers[s.paper].at,
    }
  })
  const reviews = SEEDS.flatMap((s, i) => (s.reviews ?? []).map(r => ({ mistake_id: mistakes[i].id, correct: r > 0, day: addDays(today, -Math.abs(r)) })))

  // A single statement: atomic, and one round trip, because the database can be an ocean away from the web server.
  await db.query(
    `with u as (
       insert into rebound.users(id, name, exam, exam_date, is_demo, created_at) values ($1,'Demo student','JEE',$2,true,$3)
     ), a as (
       insert into rebound.attempts(id, user_id, kind, title, status, started_at, submitted_at, score, max_score)
       select x.id, $1, 'paper', x.title, 'submitted', x.at, x.at, x.score, 300
       from jsonb_to_recordset($4::jsonb) as x(id uuid, title text, at timestamptz, score int)
     ), m as (
       insert into rebound.mistakes(id, user_id, attempt_id, question_id, subject, chapter, prompt, notes, reason, marks_lost, skipped, status, stage, review_count, due_on, created_at)
       select x.id, $1, x.attempt_id, x.question_id, x.subject, x.chapter, x.prompt, x.notes, x.reason, x.marks_lost, x.skipped, x.status, x.stage, x.review_count, x.due_on, x.at
       from jsonb_to_recordset($5::jsonb) as x(id uuid, attempt_id uuid, question_id text, subject text, chapter text, prompt text, notes text, reason text,
         marks_lost int, skipped boolean, status text, stage int, review_count int, due_on date, at timestamptz)
     )
     insert into rebound.reviews(user_id, mistake_id, correct, early, day)
     select $1, x.mistake_id, x.correct, false, x.day from jsonb_to_recordset($6::jsonb) as x(mistake_id uuid, correct boolean, day date)`,
    [userId, addDays(today, 52), now.toISOString(), JSON.stringify(papers), JSON.stringify(mistakes), JSON.stringify(reviews)])
  return userId
}
