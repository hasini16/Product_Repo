import type { Exam, PublicQuestion, TestSummary } from '../../shared/types.ts'
import { CORRECT_MARKS } from '../../shared/types.ts'
import { JEE } from './jee.ts'
import { NEET } from './neet.ts'
import type { Question, Variant } from './types.ts'

export const QUESTIONS = new Map<string, Question>([...JEE, ...NEET].map(q => [q.id, q]))

export interface Test { id: string; exam: Exam; title: string; blurb: string; minutes: number; qids: string[] }

export const TESTS: Test[] = [
  { id: 'jee-quick', exam: 'JEE', title: 'JEE Quick 6', blurb: 'Two questions per subject. The fastest way to see where your marks go.', minutes: 10, qids: ['jp1', 'jp3', 'jc1', 'jc2', 'jm1', 'jm3'] },
  { id: 'jee-mini', exam: 'JEE', title: 'JEE Mini Mock', blurb: 'Twelve questions across Physics, Chemistry and Maths.', minutes: 24, qids: JEE.map(q => q.id) },
  { id: 'neet-quick', exam: 'NEET', title: 'NEET Quick 6', blurb: 'Physics, Chemistry and Biology in six questions.', minutes: 6, qids: ['np1', 'np2', 'nc1', 'nb2', 'nb4', 'nb6'] },
  { id: 'neet-mini', exam: 'NEET', title: 'NEET Mini Mock', blurb: 'Twelve questions, half of them Biology.', minutes: 12, qids: NEET.map(q => q.id) },
]

export const getTest = (id: string) => TESTS.find(t => t.id === id)

export const summarise = (t: Test): TestSummary => ({
  id: t.id, exam: t.exam, title: t.title, blurb: t.blurb, minutes: t.minutes, count: t.qids.length, max: t.qids.length * CORRECT_MARKS,
})

/** The question as a student may see it: no answer, solution or trap notes. */
export const publicQuestion = (q: Question): PublicQuestion => ({ id: q.id, subject: q.subject, chapter: q.chapter, q: q.q, options: [...q.o] })

/** Re-attempts alternate twin, original, twin, ... starting with the twin. */
export function variantFor(q: Question, reviewCount: number): { variant: Variant; isTwin: boolean } {
  const isTwin = reviewCount % 2 === 0
  return { variant: isTwin ? q.twin : q, isTwin }
}
