import { describe, expect, it } from 'vitest'
import { QUESTIONS } from '../server/content/index.ts'
import { addDays, buildInsights, diagnose, firstSchedule, istDate, marksLost, nextSchedule, optionOrder, sanitiseAnswers, scoreAttempt, streak } from '../server/engine.ts'
import { type Mistake, type Reason, inReachMarks } from '../shared/types.ts'

const q = QUESTIONS.get('jp1')! // answer 1; trap 0 = misread, 2 = recall, 3 = calc
const noTrap = { ...q, traps: undefined }
const PER_Q = 120_000

describe('dates', () => {
  it('rolls the day over at midnight IST, not UTC', () => {
    expect(istDate(new Date('2026-12-01T18:29:59Z'))).toBe('2026-12-01')
    expect(istDate(new Date('2026-12-01T18:30:00Z'))).toBe('2026-12-02')
  })
  it('adds days across months and leap days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })
})

describe('grading', () => {
  it('scores +4 / −1 / 0', () => {
    const qs = ['jp1', 'jp2', 'jp3'].map(id => QUESTIONS.get(id)!)
    expect(scoreAttempt(qs, { jp1: { choice: 1, ms: 1 }, jp2: { choice: 0, ms: 1 }, jp3: { choice: null, ms: 1 } })).toBe(3)
  })
  it('charges a wrong answer 5 and a skip 4', () => {
    expect(marksLost(2)).toBe(5)
    expect(marksLost(null)).toBe(4)
  })
  it('cleans up hostile answer sheets', () => {
    const clean = sanitiseAnswers({ jp1: { choice: 9, ms: -5 }, jp2: { choice: '1', ms: 1e12 }, jp3: null, extra: { choice: 1 } }, ['jp1', 'jp2', 'jp3', 'constructor'], 1000)
    expect(clean).toEqual({ jp1: { choice: null, ms: 0 }, jp2: { choice: null, ms: 1000 }, jp3: { choice: null, ms: 0 }, constructor: { choice: null, ms: 0 } })
    for (const junk of [null, undefined, 'x', 4, []]) expect(sanitiseAnswers(junk, ['jp1'], 10)).toEqual({ jp1: { choice: null, ms: 0 } })
  })
})

describe('diagnosis', () => {
  const why = (choice: number | null, ms: number, question = q) => diagnose(question, { choice, ms }, PER_Q).reason
  it('reads the trap behind the chosen option', () => {
    expect(why(0, 60_000)).toBe('misread')
    expect(why(2, 60_000)).toBe('recall')
    expect(why(3, 60_000)).toBe('calc')
  })
  it('treats an instant answer as a guess even when it hit a trap', () => expect(why(0, 2_000)).toBe('guess'))
  it('splits blanks into no time and no idea', () => {
    expect(why(null, 0)).toBe('time')
    expect(why(null, 90_000)).toBe('concept')
  })
  it('falls back to pace when there is no trap', () => {
    expect(why(0, 200_000, noTrap)).toBe('concept')
    expect(why(0, 60_000, noTrap)).toBe('recall')
  })
})

describe('marks in reach', () => {
  const m = (reason: Reason, skipped = false) => inReachMarks({ reason, marksLost: skipped ? 4 : 5, skipped })
  it('counts slips in full, guesses only for the negative, and knowledge gaps not at all', () => {
    expect([m('calc'), m('misread'), m('guess'), m('guess', true), m('concept'), m('recall'), m('time', true)]).toEqual([5, 5, 1, 0, 0, 0, 0])
  })
})

describe('schedule', () => {
  const T = '2026-12-02'
  it('gives concept gaps a day to study and slips a same-day retry', () => {
    expect(firstSchedule('concept', T).dueOn).toBe('2026-12-03')
    expect(firstSchedule('calc', T).dueOn).toBe(T)
  })
  it('takes four on-time correct answers, spaced 1, 3 and 7 days, to fix a mistake', () => {
    let today = T
    let s: ReturnType<typeof nextSchedule> = { stage: 0, dueOn: T, status: 'open', early: false }
    const gaps: number[] = []
    for (let i = 0; i < 4; i++) {
      s = nextSchedule(s.stage, s.dueOn!, true, today)
      if (s.dueOn) { gaps.push((Date.parse(s.dueOn) - Date.parse(today)) / 86_400_000); today = s.dueOn }
    }
    expect(gaps).toEqual([1, 3, 7])
    expect(s).toMatchObject({ status: 'fixed', dueOn: null })
  })
  it('sends a wrong answer back to the start', () => expect(nextSchedule(3, T, false, T)).toEqual({ stage: 0, dueOn: '2026-12-03', status: 'open', early: false }))
  it('gives no credit for a correct answer before its due date', () => expect(nextSchedule(2, '2026-12-05', true, T)).toEqual({ stage: 2, dueOn: '2026-12-05', status: 'open', early: true }))
  it('still resets when an early answer is wrong', () => expect(nextSchedule(2, '2026-12-05', false, T)).toMatchObject({ stage: 0, early: true }))
  it('treats an overdue answer as on time', () => expect(nextSchedule(0, '2026-11-01', true, T)).toMatchObject({ stage: 1, dueOn: '2026-12-03', early: false }))
})

describe('option order', () => {
  it('is always a permutation, stable per seed, and varied across seeds', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 400; i++) {
      const o = optionOrder(`id:${i}`)
      expect([...o].sort()).toEqual([0, 1, 2, 3])
      expect(optionOrder(`id:${i}`)).toEqual(o)
      seen.add(o.join(''))
    }
    expect(seen.size).toBe(24)
  })
})

describe('streak', () => {
  it('survives until the end of the next day', () => {
    expect(streak(['2026-12-01', '2026-11-30', '2026-11-30'], '2026-12-02')).toBe(2)
    expect(streak(['2026-12-02', '2026-12-01'], '2026-12-02')).toBe(2)
    expect(streak(['2026-11-30'], '2026-12-02')).toBe(0)
    expect(streak([], '2026-12-02')).toBe(0)
  })
})

describe('insights', () => {
  const T = '2026-12-02'
  const mk = (p: Partial<Mistake>): Mistake => ({
    id: 'x', attemptId: null, questionId: null, subject: 'Physics', chapter: 'Kinematics', prompt: '', notes: '', reason: 'calc', reasonWhy: '',
    marksLost: 5, skipped: false, status: 'open', stage: 0, reviewCount: 0, dueOn: T, createdAt: '', hasPhoto: false, ...p,
  })
  it('adds up totals, due work and recovered marks', () => {
    const i = buildInsights({
      today: T, reviews: [{ day: T, correct: true }, { day: T, correct: false }], attempts: [{ title: 'M', date: T, score: -3, max: 24 }],
      mistakes: [
        mk({}), mk({ reason: 'concept', dueOn: '2026-12-09' }), mk({ status: 'fixed', dueOn: null, reason: 'guess', chapter: 'Optics' }),
        mk({ status: 'untagged', dueOn: null }), mk({ status: 'superseded', dueOn: null, marksLost: 4, skipped: true, reason: 'time' }),
      ],
    })
    expect(i).toMatchObject({ totalLost: 19, inReach: 6, recovered: 5, open: 2, fixed: 1, due: 1, untagged: 1, streak: 1, retentionPct: 50 })
    expect(i.headline).toBe('6 of the 19 marks you lost were in reach without learning anything new.')
    expect(i.byReason.reduce((n, b) => n + b.marks, 0)).toBe(19)
    expect(i.trend[0].pct).toBe(0)
  })
  it('handles a brand-new account', () => {
    const i = buildInsights({ today: T, reviews: [], attempts: [], mistakes: [] })
    expect(i).toMatchObject({ totalLost: 0, retentionPct: null, focus: [] })
    expect(i.headline).toContain('Take a mock')
  })
  it('keeps a "|" typed in a chapter name', () => {
    expect(buildInsights({ today: T, reviews: [], attempts: [], mistakes: [mk({ chapter: 'A|B' })] }).byChapter[0]).toMatchObject({ label: 'A|B', subject: 'Physics' })
  })
})
