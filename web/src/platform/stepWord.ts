export interface StepWords { stepStates: Record<string, string>; stepResults: Record<string, string>; outcomes: Record<string, string> }
const ANSWERED = 'answered';
const named = (words: Record<string, string>, key: string) => Object.entries(words).find(([one]) => one === key)?.[1];

export function stepWord(words: StepWords, step: { status: string; outcome: string | null }, later: boolean): string {
  if (step.status === 'held' && later) return named(words.stepStates, ANSWERED) ?? step.status;
  if (step.status === 'done' && step.outcome) return named(words.stepResults, step.outcome) ?? named(words.outcomes, step.outcome) ?? step.outcome;
  return named(words.stepStates, step.status) ?? step.status;
}
export const stepMoved = (step: { status: string }, later: boolean): boolean => step.status === 'held' && later;
