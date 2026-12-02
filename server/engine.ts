// Pure product logic: grading, diagnosis, scheduling, insights. No I/O, so all of it is unit-tested.
import type { Answer, Answers, Bucket, Insights, Mistake, Reason, Subject } from '../shared/types.ts'
import { CORRECT_MARKS, INTERVALS, STAGES_TO_FIX, WRONG_MARKS, inReachMarks, reasonInfo } from '../shared/types.ts'
import type { Question } from './content/types.ts'

const DAY = 86_400_000

/** The student's calendar day. Both exams are Indian, so a "day" always means IST. */
export const istDate = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)

export const addDays = (ymd: string, n: number) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10)

export function sanitiseAnswers(raw: unknown, qids: string[], maxMs: number): Answers {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, { choice?: unknown; ms?: unknown } | null>
  const out: Answers = {}
  for (const id of qids) {
    const a = Object.hasOwn(src, id) ? src[id] : null
    const choice = Number.isInteger(a?.choice) && (a!.choice as number) >= 0 && (a!.choice as number) <= 3 ? (a!.choice as number) : null
    const ms = typeof a?.ms === 'number' && Number.isFinite(a.ms) ? Math.min(Math.max(0, Math.round(a.ms)), maxMs) : 0
    out[id] = { choice, ms }
  }
  return out
}

export const marksFor = (choice: number | null, correct: number) => (choice === null ? 0 : choice === correct ? CORRECT_MARKS : WRONG_MARKS)

export const scoreAttempt = (questions: Question[], answers: Answers) =>
  questions.reduce((sum, q) => sum + marksFor(answers[q.id]?.choice ?? null, q.a), 0)

/**
 * First guess at why a question was lost, for the student to confirm or change.
 * Uses the option they picked (a wrong option can carry a known trap) and the time they spent.
 */
export function diagnose(q: Question, ans: Answer, perQuestionMs: number): { reason: Reason; why: string } {
  const sec = Math.round(ans.ms / 1000)
  if (ans.choice === null) {
    return ans.ms < 5_000
      ? { reason: 'time', why: ans.ms < 500 ? 'You never opened it' : `You gave it only ${sec}s` }
      : { reason: 'concept', why: `You spent ${sec}s, then left it blank` }
  }
  if (ans.ms < perQuestionMs * 0.04) return { reason: 'guess', why: `You answered in ${sec}s, too fast to have solved it` }
  const trap = q.traps?.[ans.choice]
  if (trap) return { reason: trap[0], why: trap[1] }
  if (ans.ms > perQuestionMs * 1.5) return { reason: 'concept', why: `You spent ${sec}s and it still went wrong` }
  return { reason: 'recall', why: 'Wrong at a normal pace, with no clear trap' }
}

/** Skipping costs the 4 you could have had. A wrong answer costs those 4 plus the negative. */
export const marksLost = (choice: number | null) => (choice === null ? CORRECT_MARKS : CORRECT_MARKS - WRONG_MARKS)

export interface Schedule { stage: number; dueOn: string | null; status: 'open' | 'fixed' }

export const firstSchedule = (reason: Reason, today: string): Schedule => ({ stage: 0, dueOn: addDays(today, reasonInfo(reason).firstDelay), status: 'open' })

/**
 * Correct when due: move one stage up, fixed after the last.
 * Wrong: back to the start, due tomorrow.
 * Correct but early: no progress, because recalling it before the gap proves nothing.
 */
export function nextSchedule(stage: number, dueOn: string, correct: boolean, today: string): Schedule & { early: boolean } {
  const early = dueOn > today
  if (!correct) return { stage: 0, dueOn: addDays(today, 1), status: 'open', early }
  if (early) return { stage, dueOn, status: 'open', early }
  const next = stage + 1
  if (next >= STAGES_TO_FIX) return { stage: next, dueOn: null, status: 'fixed', early }
  return { stage: next, dueOn: addDays(today, INTERVALS[next - 1]), status: 'open', early }
}

/** Stable shuffle of option positions: a re-attempt keeps its order on refresh but changes between rounds. */
export function optionOrder(seed: string): number[] {
  let h = 2166136261
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0
  const order = [0, 1, 2, 3]
  for (let i = 3; i > 0; i--) {
    h = (Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9) >>> 0
    const j = h % (i + 1)
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  return order
}

/** Consecutive days with at least one re-attempt, ending today or yesterday. */
export function streak(days: string[], today: string): number {
  const set = new Set(days)
  let d = set.has(today) ? today : addDays(today, -1)
  let n = 0
  while (set.has(d)) { n++; d = addDays(d, -1) }
  return n
}

export interface InsightInput {
  mistakes: Mistake[]
  attempts: { title: string; date: string; score: number; max: number }[]
  reviews: { day: string; correct: boolean }[]
  today: string
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function buildInsights({ mistakes, attempts, reviews, today }: InsightInput): Insights {
  // Superseded rows stay in the totals: they are marks that really were lost in an earlier mock.
  const tagged = mistakes.filter(m => m.status !== 'untagged')
  const group = (key: (m: Mistake) => string) => {
    const map = new Map<string, Bucket>()
    for (const m of tagged) {
      const k = key(m)
      const b = map.get(k) ?? { key: k, label: k, marks: 0, count: 0 }
      b.marks += m.marksLost
      b.count++
      map.set(k, b)
    }
    return [...map.values()].sort((a, b) => b.marks - a.marks || a.key.localeCompare(b.key))
  }
  const sum = (xs: Mistake[], f: (m: Mistake) => number) => xs.reduce((n, m) => n + f(m), 0)

  const totalLost = sum(tagged, m => m.marksLost)
  const inReach = sum(tagged, inReachMarks)
  const fixed = tagged.filter(m => m.status === 'fixed')
  const open = tagged.filter(m => m.status === 'open')
  const due = open.filter(m => m.dueOn! <= today)

  const byReason = group(m => m.reason).map(b => {
    const info = reasonInfo(b.key as Reason)
    return { ...b, label: info.label, inReach: info.inReach }
  })
  const byChapter = group(m => `${m.subject}|${m.chapter}`).map(b => {
    const [subject, ...chapter] = b.key.split('|')
    return { ...b, label: chapter.join('|'), subject: subject as Subject }
  })

  const focus: Insights['focus'] = []
  if (byReason[0]) {
    const r = byReason[0]
    focus.push({ title: `${r.label} costs you the most: ${plural(r.marks, 'mark')} (${Math.round((r.marks / totalLost) * 100)}%)`, detail: reasonInfo(r.key as Reason).advice })
  }
  const weakest = byChapter.find(c => c.count >= 2) ?? byChapter[0]
  if (weakest) focus.push({ title: `${weakest.label} is your leakiest chapter`, detail: `${plural(weakest.marks, 'mark')} lost across ${plural(weakest.count, 'question')} in ${weakest.subject}.` })
  if (due.length) focus.push({ title: `${plural(due.length, 're-attempt')} due now`, detail: `Worth ${plural(sum(due, m => m.marksLost), 'mark')}. Takes about ${Math.max(1, Math.round(due.length * 1.5))} min.` })

  const headline = totalLost === 0
    ? 'Take a mock or log one to see where your marks go.'
    : inReach > 0
      ? `${inReach} of the ${plural(totalLost, 'mark')} you lost were in reach without learning anything new.`
      : `All ${plural(totalLost, 'mark')} you lost need study or pacing, not just care.`

  return {
    totalLost, inReach, recovered: sum(fixed, m => m.marksLost),
    open: open.length, fixed: fixed.length, due: due.length,
    untagged: mistakes.filter(m => m.status === 'untagged').length,
    streak: streak(reviews.map(r => r.day), today),
    retentionPct: reviews.length ? Math.round((reviews.filter(r => r.correct).length / reviews.length) * 100) : null,
    byReason, byChapter: byChapter.slice(0, 6), bySubject: group(m => m.subject),
    trend: attempts.map(a => ({ ...a, pct: Math.max(0, Math.round((a.score / a.max) * 100)) })),
    headline, focus,
  }
}
