export const OPERATORS = ['equals', 'not_equals', 'contains', 'not_contains', 'empty', 'not_empty', 'greater', 'less', 'matches'] as const;
export type Operator = (typeof OPERATORS)[number];
export const ALONE: readonly Operator[] = ['empty', 'not_empty'];
export const COMBINE = ['all', 'any'] as const;
export type Combine = (typeof COMBINE)[number];
export const NO = 'no';
export interface Check { left: string; operator: Operator; right: string }

const isOperator = (value: unknown): value is Operator => OPERATORS.some((one) => one === value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export function checksOf(stored: string | undefined): Check[] {
  try {
    const raw: unknown = JSON.parse(stored || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((one: unknown) => {
      if (typeof one !== 'object' || one === null) return [];
      const fields = Object.fromEntries(Object.entries(one));
      return isOperator(fields.operator) ? [{ left: text(fields.left), operator: fields.operator, right: text(fields.right) }] : [];
    });
  } catch { return []; }
}

const asNumber = (value: string): number | null => (value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : null);
function compared(left: string, right: string, sign: number): boolean {
  const a = asNumber(left);
  const b = asNumber(right);
  const order = a !== null && b !== null ? Math.sign(a - b) : Math.sign(left.localeCompare(right));
  return order === sign;
}

function matches(left: string, right: string): boolean {
  try { return new RegExp(right).test(left); } catch { return false; }
}

export function holds(operator: Operator, left: string, right: string): boolean {
  const rules: Record<Operator, () => boolean> = {
    equals: () => left.trim() === right.trim(), not_equals: () => left.trim() !== right.trim(),
    contains: () => left.toLowerCase().includes(right.toLowerCase()), not_contains: () => !left.toLowerCase().includes(right.toLowerCase()),
    empty: () => left.trim() === '', not_empty: () => left.trim() !== '',
    greater: () => compared(left, right, 1), less: () => compared(left, right, -1), matches: () => matches(left, right),
  };
  return rules[operator]();
}

export function passes(checks: Check[], combine: Combine, fill: (text: string) => string): boolean {
  const results = checks.map((check) => holds(check.operator, fill(check.left), fill(check.right)));
  return combine === 'any' ? results.some(Boolean) : results.every(Boolean);
}

export const ELSE = 'else';
export const MAX_CASES = 12;
export interface SwitchCase { name: string; checks: Check[] }
const RESERVED = new Set(['pass', ELSE, 'error', 'no_answer', 'changes', 'fail', 'conflict', NO]);
export function casesOf(stored: string | undefined): SwitchCase[] {
  try {
    const raw: unknown = JSON.parse(stored || '[]');
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    return raw.flatMap((one: unknown) => {
      if (typeof one !== 'object' || one === null) return [];
      const fields = Object.fromEntries(Object.entries(one));
      const name = text(fields.name).trim();
      if (!name || RESERVED.has(name) || seen.has(name)) return [];
      seen.add(name);
      return [{ name, checks: checksOf(JSON.stringify(Array.isArray(fields.checks) ? fields.checks : [])) }];
    }).slice(0, MAX_CASES);
  } catch { return []; }
}
