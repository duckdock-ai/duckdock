export const DECISION_SETTINGS = { pages: 'decision_pages', records: 'decision_files' } as const;
export const DECISION_DEFAULTS = { pages: 'decision\nstandard\ngotcha\nnote', records: 'AGENTS.md\nCLAUDE.md\ndocs/adr/*.md\ndoc/adr/*.md' } as const;
export const DECISION_SOURCES = ['page', 'file'] as const;
export type DecisionSource = (typeof DECISION_SOURCES)[number];
export interface CheckedDecision { id: string; title: string; source: DecisionSource }
export interface DecisionBreak { decision: CheckedDecision; file: string; line: number | null; end_line: number | null; severity: string; text: string }
export const COUNT_FIELD = 'count';
export const CHECKED_FIELD = 'checked';
