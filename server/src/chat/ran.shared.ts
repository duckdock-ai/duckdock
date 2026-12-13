export interface Ran { command: string; ok: boolean; output: string; ms: number }

export function ranByPerson(text: string): Ran | undefined {
  const raw: unknown = JSON.parse(text);
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { command, ok, output, ms } = raw as Record<string, unknown>;
  return typeof command === 'string' && typeof ok === 'boolean' && typeof output === 'string' && typeof ms === 'number' ? { command, ok, output, ms } : undefined;
}
