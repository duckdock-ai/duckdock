export interface CutTurn { input_id: string; sender: string; question: boolean }
export const CUT_TURN_OUTCOMES = { retried: 'retried', dropped: 'dropped' } as const;

export function cutTurnOf(text: string): CutTurn | undefined {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return undefined; }
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { input_id: inputId, sender, question } = raw as Record<string, unknown>;
  return typeof inputId === 'string' && typeof sender === 'string' ? { input_id: inputId, sender, question: question === true } : undefined;
}
