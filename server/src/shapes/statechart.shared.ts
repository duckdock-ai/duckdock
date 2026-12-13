export const PHASE_COLOURS = ['blue', 'orange', 'purple', 'yellow', 'teal', 'tan', 'pink'] as const;
export type PhaseColour = (typeof PHASE_COLOURS)[number];
export interface ChartState { id: string; path: string[]; phase: string; start: boolean; marks: number[] }
export interface ChartStep { from: string; to: string; label: string }
export interface ChartRegion { name: string; states: ChartState[]; steps: ChartStep[] }
export interface ChartBug { n: number; rule: string; sentence: string; path: string[] }
export interface Statechart { title: string; regions: ChartRegion[]; phases: Record<string, PhaseColour>; bugs: ChartBug[]; distinct: number; whole: boolean }
export interface StoredChart { id: string; project_id: string; task_id: string | null; path: string; title: string; passed: boolean; stale: boolean; covers: string[]; checked: number; chart: Statechart | null; output: string }
