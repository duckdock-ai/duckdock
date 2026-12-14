export const RESULT = { ends: 'ends', holds: 'holds', waits: 'waits' } as const;
export interface Ended { kind: typeof RESULT.ends; outcome: string; note?: string; input?: string; output?: unknown }
export interface Held { kind: typeof RESULT.holds; text: string; question?: boolean; hosts?: string[]; denials?: string[]; turns?: number }
export interface Waiting { kind: typeof RESULT.waits; until: number; afterwards?: () => void }
export type StepResult = Ended | Held | Waiting;
export const ends = (outcome: string, more: Omit<Ended, 'kind' | 'outcome'> = {}): Ended => ({ kind: RESULT.ends, outcome, ...more });
export const holds = (text: string, question?: boolean, hosts: string[] = [], denials: string[] = []): Held => ({ kind: RESULT.holds, text, ...(question ? { question } : {}), ...(hosts.length ? { hosts } : {}), ...(denials.length ? { denials } : {}) });
export const waits = (until: number, afterwards?: () => void): Waiting => ({ kind: RESULT.waits, until, ...(afterwards ? { afterwards } : {}) });
export const isHeld = (result: object): result is Held => 'kind' in result && result.kind === RESULT.holds;
