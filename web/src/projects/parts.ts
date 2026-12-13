export const PARTS = ['knowledge', 'tasks', 'pipelines', 'chat'] as const;
export type Part = (typeof PARTS)[number];
