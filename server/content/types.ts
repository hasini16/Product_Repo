import type { Reason, Subject } from '../../shared/types.ts'

export interface Variant { q: string; o: [string, string, string, string]; a: number; s: string }
export interface Question extends Variant {
  id: string
  subject: Subject
  chapter: string
  /** What picking a specific wrong option reveals about the student. */
  traps?: Record<number, [Reason, string]>
  /** Same concept, different values: used for re-attempts so the option cannot be memorised. */
  twin: Variant
}
