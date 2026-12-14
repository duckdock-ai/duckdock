export type GateOperator = 'equals' | 'not_equals' | 'contains' | 'not_contains' | 'empty' | 'not_empty' | 'greater' | 'less' | 'matches';
export interface GateCheck { left: string; operator: GateOperator; right: string; value: string; passed: boolean }
export interface GateSays {
  passed: Record<string, string>; passedAny: (kind: string) => string; notFailed: (kind: string) => string;
  none: Record<string, string>; noneAny: (kind: string) => string; fewer: (kind: string, n: string) => string;
}
export interface GateWords { says: GateSays; kinds: Record<string, string>; operators: Record<GateOperator, string> }

const EVIDENCE_PLACE = /^\{\{\s*evidence\.([a-z][a-z0-9_]*)\.(status|open)\s*\}\}$/;
const PASSED = 'passed';
const FAILED = 'failed';
const NONE = '0';
const ONE = '1';

export const rawCheck = (w: GateWords, check: GateCheck): string => `${check.left} ${w.operators[check.operator]} ${check.right}`.trim();

function plainOf(w: GateWords, kind: string, field: string, check: GateCheck): string {
  const said = w.says;
  const name = w.kinds[kind] ?? kind;
  const right = check.right.trim();
  if (field === 'status' && check.operator === 'equals' && right === PASSED) return said.passed[kind] ?? said.passedAny(name);
  if (field === 'status' && check.operator === 'not_equals' && right === FAILED) return said.notFailed(name);
  const noneOpen = (check.operator === 'equals' && right === NONE) || (check.operator === 'less' && right === ONE);
  if (field === 'open' && noneOpen) return said.none[kind] ?? said.noneAny(name);
  if (field === 'open' && check.operator === 'less') return said.fewer(name, right);
  return '';
}

export function plainCheck(w: GateWords, check: GateCheck): string {
  const evidence = EVIDENCE_PLACE.exec(check.left.trim());
  const plain = evidence ? plainOf(w, evidence[1] ?? '', evidence[2] ?? '', check) : '';
  return plain || rawCheck(w, check);
}
