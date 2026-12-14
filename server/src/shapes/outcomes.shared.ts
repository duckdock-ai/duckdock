import { casesOf } from './condition.shared.js';
export const ERROR_OUTCOME = 'error';
export const ON_FAIL = ['stop', 'pass', ERROR_OUTCOME] as const;
export type OnFail = (typeof ON_FAIL)[number];
export const NO_ANSWER = 'no_answer';
export const MAX_ANSWER_HOURS = 720;
export const errorOutcome = { id: ERROR_OUTCOME, to: 'next', rework: false, failure: true } as const;
export const noAnswerOutcome = { id: NO_ANSWER, to: 'next', rework: false, failure: false } as const;
export interface OutcomePolicy { on_fail?: OnFail; answer_hours?: number }
export interface OutcomeStep { policy?: OutcomePolicy | undefined; settings?: Record<string, string> | undefined }
type CaseOutcome = { id: string; to: 'next'; rework: false; failure: false };
const holdsFor = (when: { setting: string; is: string } | undefined, step: OutcomeStep | null | undefined): boolean => !when || step?.settings?.[when.setting] === when.is;
export function outcomesOf<O extends { id: string; when?: { setting: string; is: string } | undefined }>(outcomes: readonly O[] | undefined, step: OutcomeStep | null | undefined): (O | CaseOutcome | typeof errorOutcome | typeof noAnswerOutcome)[] {
  const policy = step?.policy;
  const cases: CaseOutcome[] = casesOf(step?.settings?.cases).map((one) => ({ id: one.name, to: 'next', rework: false, failure: false }));
  const own: (O | CaseOutcome | typeof errorOutcome | typeof noAnswerOutcome)[] = [...cases, ...(outcomes ?? []).filter((o) => holdsFor(o.when, step))];
  const has = (id: string) => own.some((o) => o.id === id);
  if (policy?.on_fail === ERROR_OUTCOME && !has(ERROR_OUTCOME)) own.push(errorOutcome);
  if ((policy?.answer_hours ?? 0) > 0 && !has(NO_ANSWER)) own.push(noAnswerOutcome);
  return own;
}
