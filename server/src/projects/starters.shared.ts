export const STARTERS = ['agents', 'tests', 'explain', 'commit', 'ci', 'readme', 'plan'] as const;
export type Starter = (typeof STARTERS)[number];
export interface StarterAsk { kind: Starter; detail: string }
export interface RecentRepo { name: string; path: string; shown: string; changed: number }
