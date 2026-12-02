export type Exam = 'JEE' | 'NEET'
export type Subject = 'Physics' | 'Chemistry' | 'Maths' | 'Biology'
export type Reason = 'concept' | 'recall' | 'calc' | 'misread' | 'guess' | 'time'
export type MistakeStatus = 'untagged' | 'open' | 'fixed' | 'superseded'

export const EXAM_SUBJECTS: Record<Exam, Subject[]> = {
  JEE: ['Physics', 'Chemistry', 'Maths'],
  NEET: ['Physics', 'Chemistry', 'Biology'],
}

export interface ReasonInfo {
  id: Reason
  label: string
  hint: string
  /** true when the marks were in reach without learning anything new */
  inReach: boolean
  /** days until the first re-attempt */
  firstDelay: number
  advice: string
}

export const REASONS: ReasonInfo[] = [
  { id: 'concept', label: 'Concept gap', hint: 'I did not know how to solve it', inReach: false, firstDelay: 1, advice: 'Re-study the chapter before you re-attempt. More mocks alone will not fix these.' },
  { id: 'recall', label: 'Forgot it', hint: 'I knew it once, but the formula or fact did not come', inReach: false, firstDelay: 0, advice: 'Short daily recall beats re-reading. Keep clearing your queue.' },
  { id: 'calc', label: 'Calculation slip', hint: 'Right method, wrong arithmetic', inReach: true, firstDelay: 0, advice: 'Write one more line of working, and check units before you mark the bubble.' },
  { id: 'misread', label: 'Misread it', hint: 'I answered a different question', inReach: true, firstDelay: 0, advice: 'Underline what is asked before solving. Check it again before you mark.' },
  { id: 'guess', label: 'Wrong guess', hint: 'I guessed and took the negative', inReach: true, firstDelay: 1, advice: 'Guess only when you can rule out two options. Otherwise, skip it.' },
  { id: 'time', label: 'Ran out of time', hint: 'I never got to it properly', inReach: false, firstDelay: 0, advice: 'Do a first pass of sure-shot questions, then come back.' },
]
export const REASON_IDS = REASONS.map(r => r.id)
export const reasonInfo = (id: Reason) => REASONS.find(r => r.id === id)!

/** Spaced re-attempt gaps in days. Passing the last one marks a mistake as fixed. */
export const INTERVALS = [1, 3, 7] as const
/** Correct re-attempts in a row needed to call a mistake fixed. */
export const STAGES_TO_FIX = INTERVALS.length + 1

export const CORRECT_MARKS = 4
export const WRONG_MARKS = -1

export interface PublicQuestion { id: string; subject: Subject; chapter: string; q: string; options: string[] }
export interface TestSummary { id: string; exam: Exam; title: string; blurb: string; minutes: number; count: number; max: number }
export interface Answer { choice: number | null; ms: number }
export type Answers = Record<string, Answer>

export interface User { id: string; name: string; email: string | null; exam: Exam; examDate: string | null; isDemo: boolean }

export interface AttemptRow {
  id: string; kind: 'mock' | 'paper'; testId: string | null; title: string; status: 'in_progress' | 'submitted'
  startedAt: string; submittedAt: string | null; score: number | null; maxScore: number
}

export interface Mistake {
  id: string; attemptId: string | null; questionId: string | null
  subject: Subject; chapter: string; prompt: string; notes: string
  reason: Reason; reasonWhy: string; marksLost: number; skipped: boolean
  status: MistakeStatus; stage: number; reviewCount: number; dueOn: string | null; createdAt: string; hasPhoto: boolean
}

export interface ReviewedQuestion extends PublicQuestion {
  choice: number | null; correct: number; solution: string; ms: number; mistake: Mistake | null
}

export interface QueueItem { mistake: Mistake; question: { q: string; options: string[]; isTwin: boolean } | null; early: boolean }

export interface ReviewResult {
  correct: boolean; early: boolean; status: 'open' | 'fixed'; stage: number; dueOn: string | null
  correctOption: number | null; solution: string
}

export interface Bucket { key: string; label: string; marks: number; count: number }
export interface Insights {
  totalLost: number; inReach: number; recovered: number
  open: number; fixed: number; due: number; untagged: number; streak: number; retentionPct: number | null
  byReason: (Bucket & { inReach: boolean })[]
  byChapter: (Bucket & { subject: Subject })[]
  bySubject: Bucket[]
  trend: { title: string; date: string; score: number; max: number; pct: number }[]
  headline: string
  focus: { title: string; detail: string }[]
}

/** The part of a lost question that needed no new learning. A bad guess only gives back its negative mark. */
export function inReachMarks(m: Pick<Mistake, 'reason' | 'marksLost' | 'skipped'>): number {
  if (!reasonInfo(m.reason).inReach) return 0
  if (m.reason === 'guess') return m.skipped ? 0 : Math.min(m.marksLost, -WRONG_MARKS)
  return m.marksLost
}
