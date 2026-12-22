export const STEP_KINDS = ['read', 'search', 'action'] as const;
export type StepKind = (typeof STEP_KINDS)[number];
const LOOKING: Record<string, StepKind> = { Read: 'read', memory_read: 'read', task_details: 'read', Grep: 'search', Glob: 'search', memory_search: 'search', conversations_search: 'search' };

export const stepKind = (name: string): StepKind => LOOKING[name] ?? 'action';

export interface StepCall { name: string; input: string }
export function stepCallOf(text: string): StepCall {
  const space = text.indexOf(' ');
  return space < 0 ? { name: text, input: '' } : { name: text.slice(0, space), input: text.slice(space + 1) };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const TARGET_FIELDS = ['file_path', 'pattern', 'path', 'query', 'id', 'name', 'title', 'summary'];
const TARGET_IN_CUT = new RegExp(`"(?:${TARGET_FIELDS.join('|')})":"((?:[^"\\\\]|\\\\.)*)"`);

export function stepTarget(input: string): string {
  let raw: unknown;
  try { raw = JSON.parse(input); } catch { return TARGET_IN_CUT.exec(input)?.[1] ?? input; }
  if (!isRecord(raw)) return input;
  const field = TARGET_FIELDS.find((key) => typeof raw[key] === 'string' && raw[key] !== '');
  const value = field ? raw[field] : undefined;
  if (typeof value === 'string') return value;
  return Object.entries(raw).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([key, v]) => `${key}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join(', ');
}

export type StepCounts = Record<StepKind, number>;
export function stepCounts(names: string[]): StepCounts {
  const counts: StepCounts = { read: 0, search: 0, action: 0 };
  for (const name of names) counts[stepKind(name)] += 1;
  return counts;
}
