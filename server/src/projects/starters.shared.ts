export const STARTERS = ['agents', 'tests', 'explain', 'plan'] as const;
export type Starter = (typeof STARTERS)[number];
export interface RecentRepo { name: string; path: string; shown: string; changed: number }
