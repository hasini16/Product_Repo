import { describe, expect, it } from 'vitest'
import { QUESTIONS, TESTS, publicQuestion } from '../server/content/index.ts'
import { EXAM_SUBJECTS, REASON_IDS } from '../shared/types.ts'

const frac = (n: number, d: number): string => {
  const g = (a: number, b: number): number => (b ? g(b, a % b) : a)
  return `${n / g(n, d)}/${d / g(n, d)}`
}
const opt = (id: string, which: 'main' | 'twin') => { const q = QUESTIONS.get(id)!; const v = which === 'twin' ? q.twin : q; return v.o[v.a] }
const transcribe = (template: string) => `5′-${[...template].map(b => ({ T: 'A', A: 'U', C: 'G', G: 'C' })[b]).join('')}-3′`

describe('question bank', () => {
  for (const q of QUESTIONS.values()) {
    it(`${q.id} is well formed`, () => {
      for (const v of [q, q.twin]) {
        expect(v.a).toBeGreaterThanOrEqual(0)
        expect(v.a).toBeLessThanOrEqual(3)
        expect(new Set(v.o).size).toBe(4)
        expect(v.s.length).toBeGreaterThan(10)
      }
      expect(q.twin.q).not.toBe(q.q)
      for (const [i, [reason]] of Object.entries(q.traps ?? {})) {
        expect(Number(i)).not.toBe(q.a) // a trap on the right answer would accuse a student who got it right
        expect(REASON_IDS).toContain(reason)
      }
    })
  }
  it('never leaks answers to the browser', () => {
    expect(Object.keys(publicQuestion(QUESTIONS.get('jp1')!)).sort()).toEqual(['chapter', 'id', 'options', 'q', 'subject'])
  })
  it('only uses subjects that belong to the exam', () => {
    for (const t of TESTS) for (const id of t.qids) expect(EXAM_SUBJECTS[t.exam]).toContain(QUESTIONS.get(id)!.subject)
  })

  // Every numeric answer key is recomputed here from the numbers in the question.
  const computed: [string, string, string][] = [
    ['jp1', `${(2 * 20 * 0.5) / 10} s`, `${(2 * 30 * 0.5) / 10} s`],
    ['jp2', `${(0.5 * 2 * 36) / 9} m`, `${(0.5 * 3 * 16) / 8} m`],
    ['jp3', `${9 / (3 + 6)} A`, `${12 / (2 + 4)} A`],
    ['jp4', `${Math.round(1 / (1 / 20 - 1 / 30))} cm`, `${Math.round(1 / (1 / 10 - 1 / 15))} cm`],
    ['jc1', `${Math.min(4 / 2, (16 / 32) * 2)} mol`, `${Math.min(6 / 2, (32 / 32) * 2)} mol`],
    ['jc2', `${Math.round(-Math.log10((0.1 * 10) / 1000))}`, `${Math.round(-Math.log10((1 * 1) / 100))}`],
    ['jm1', `${5 ** 2 - 2 * 3}`, `${4 ** 2 - 2 * 1}`],
    ['jm2', `${4 ** 2 / 2}`, `${6 ** 2 / 2}`],
    ['jm3', frac(4 * 3, 10 * 9), frac(5 * 4, 10 * 9)],
    ['jm4', `${2 ** 3 * 4}`, `${3 ** 3 * 2}`],
    ['np1', `${(2 / 2) * (2 * 5 - 1)} m`, `${(4 / 2) * (2 * 3 - 1)} m`],
    ['np2', `${300 * 2 - 273} °C`, `${300 * 3 - 273} °C`],
    ['np3', frac(1, 2 ** (24 / 8)), frac(1, 2 ** (20 / 5))],
    ['nc1', `${3 ** 2}`, `${4 ** 2}`],
    ['nc3', '3 F', `${0.5 * 2} F`],
    ['nb2', frac(9, 16), frac(3, 16)],
    ['nb6', transcribe('TACGGA'), transcribe('TACCTG')],
  ]
  for (const [id, main, twin] of computed) {
    it(`${id} answer key matches the calculation`, () => {
      expect(opt(id, 'main')).toBe(main)
      expect(opt(id, 'twin')).toBe(twin)
    })
  }
})
