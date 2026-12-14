export type ProblemPlace = 'task' | 'environment' | 'system';
export interface ProblemLine { what: string; seen: string; agents: string[]; tasks: string[]; times: number; first: number; last: number; ids: string[] }
export interface ProblemGroup { key: string; place: ProblemPlace; task_id: string | null; title: string; lines: ProblemLine[]; last: number }
