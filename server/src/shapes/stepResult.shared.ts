export const RESULT = { ends: 'ends', holds: 'holds', waits: 'waits' } as const;
export interface Conflicted { with: string[]; files: string[] }
export interface Ended { kind: typeof RESULT.ends; outcome: string; note?: string; input?: string; output?: unknown; conflict?: Conflicted }
export interface Held { kind: typeof RESULT.holds; text: string; question?: boolean; asks?: string[]; turns?: number; conflict?: Conflicted & { tries: number; back: string } }
export interface Waiting { kind: typeof RESULT.waits; until: number; afterwards?: () => void; stays?: true }
export type StepResult = Ended | Held | Waiting;
export const ends = (outcome: string, more: Omit<Ended, 'kind' | 'outcome'> = {}): Ended => ({ kind: RESULT.ends, outcome, ...more });
export const holds = (text: string, question?: boolean, asks: string[] = []): Held => ({ kind: RESULT.holds, text, ...(question ? { question } : {}), ...(asks.length ? { asks } : {}) });
export const waits = (until: number, afterwards?: () => void): Waiting => ({ kind: RESULT.waits, until, ...(afterwards ? { afterwards } : {}) });
export const waitsInPlace = (until: number, afterwards?: () => void): Waiting => ({ ...waits(until, afterwards), stays: true });
export const isHeld = (result: object): result is Held => 'kind' in result && result.kind === RESULT.holds;
