export const DONE_LINE = '[DONE]';
export interface Completion { id: string; model: string; created: number }
export interface Delta { role?: 'assistant'; content?: string }
type Finish = 'stop' | null;

export const completionChunk = (c: Completion, delta: Delta, finish: Finish) => ({
  id: c.id, object: 'chat.completion.chunk' as const, created: c.created, model: c.model,
  choices: [{ index: 0, delta, finish_reason: finish }],
});

export const completionWhole = (c: Completion, content: string) => ({
  id: c.id, object: 'chat.completion' as const, created: c.created, model: c.model,
  choices: [{ index: 0, message: { role: 'assistant' as const, content }, finish_reason: 'stop' as const }],
  usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
});

export const modelEntry = (id: string, created: number) => ({ id, object: 'model' as const, created, owned_by: 'duckdock' });
export const apiError = (message: string, type: string, code: string) => ({ error: { message, type, code } });
