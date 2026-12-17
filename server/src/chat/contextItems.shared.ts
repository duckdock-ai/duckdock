export const CONTEXT_ITEMS = ['environment', 'goal', 'instructions', 'memory', 'connectors', 'outputs', 'worktree', 'route', 'brief', 'results'] as const;
export type ContextItem = (typeof CONTEXT_ITEMS)[number];
export const CONTEXT_MARK = 'context.';
export const contextMark = (item: ContextItem): string => `${CONTEXT_MARK}${item}`;

export interface RulesFileShown { path: string; kb: number }
export interface ChatContextShown { connection: string; rules: RulesFileShown[]; process: string; layer: string }
