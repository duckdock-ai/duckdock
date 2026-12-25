export interface FieldSpec { type?: string; enum?: unknown[] }
export type FieldShape = 'choice' | 'switch' | 'number' | 'text' | 'list' | 'names' | 'group' | 'rows' | 'raw';
export type Namer = (value: string) => string | null;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const textOfItem = (item: unknown): string | null => (typeof item === 'string' ? item : isRecord(item) && typeof item.text === 'string' ? item.text : null);

export const sentenceOf = (key: string): string => { const words = key.replace(/[_.-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim().toLowerCase(); return `${words.charAt(0).toUpperCase()}${words.slice(1)}`; };

export function listOf(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const texts = value.map(textOfItem);
  return texts.every((one): one is string => one !== null) ? texts : null;
}

export const linesOf = (text: string): string[] => text.split('\n').map((line) => line.trim()).filter(Boolean);

export function namesOf(value: unknown, name: Namer): string[] | null {
  const ids = typeof value === 'string' ? [value] : listOf(value);
  if (!ids?.length) return null;
  const names = ids.map(name);
  return names.every((one): one is string => one !== null) ? names : null;
}

const flatGroup = (value: unknown): value is Record<string, string> => isRecord(value) && Object.values(value).every((one) => typeof one === 'string');

export function rowKeysOf(value: unknown): string[] | null {
  if (!Array.isArray(value) || !value.length || !value.every(flatGroup)) return null;
  return [...new Set(value.flatMap((row) => Object.keys(row)))];
}

export function shapeOf(value: unknown, spec: FieldSpec, name: Namer): FieldShape {
  if (namesOf(value, name)) return 'names';
  if (spec.enum) return 'choice';
  if (typeof value === 'boolean' || spec.type === 'boolean') return 'switch';
  if (typeof value === 'number' || spec.type === 'number' || spec.type === 'integer') return 'number';
  if (typeof value === 'string' || spec.type === 'string') return 'text';
  if (listOf(value) || (value === undefined && spec.type === 'array')) return 'list';
  if (flatGroup(value)) return 'group';
  if (rowKeysOf(value)) return 'rows';
  return 'raw';
}
