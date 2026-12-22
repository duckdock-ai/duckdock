export const STEP_JOIN = ' / ';
export const PHASE_COLOURS = ['blue', 'orange', 'purple', 'yellow', 'teal', 'tan', 'pink'] as const;
export type PhaseColour = (typeof PHASE_COLOURS)[number];
export interface ChartState { id: string; path: string[]; phase: string; start: boolean; marks: number[] }
export interface ChartStep { from: string; to: string; label: string }
export interface ChartRegion { name: string; states: ChartState[]; steps: ChartStep[] }
export interface ChartBug { n: number; rule: string; sentence: string; path: string[] }
export interface Statechart { title: string; regions: ChartRegion[]; phases: Record<string, PhaseColour>; bugs: ChartBug[]; distinct: number; whole: boolean }
export const CHART_OUTCOMES = ['holds', 'broken', 'unconfirmed', 'faulty', 'tool', 'failed'] as const;
export type ChartOutcome = (typeof CHART_OUTCOMES)[number];
export const CHECKER_LACKS = ['java', 'newerJava', 'checker'] as const;
export type CheckerLack = (typeof CHECKER_LACKS)[number];
export interface StoredChart { id: string; project_id: string; task_id: string | null; path: string; title: string; passed: boolean; stale: boolean; covers: string[]; checked: number; chart: Statechart | null; output: string; outcome: ChartOutcome; lacks: CheckerLack[] }
