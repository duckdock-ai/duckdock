import type { DecisionBreak } from '../../../server/src/shapes/decisions.shared';

export const SEVERITY_COLOR: Record<string, string> = { blocker: 'red', major: 'orange', minor: 'gray' };
export const DEFAULT_SEVERITY_COLOR = 'orange';

export function breakPlace(one: Pick<DecisionBreak, 'file' | 'line' | 'end_line'>): string {
  if (!one.file) return '';
  if (!one.line) return one.file;
  return one.end_line && one.end_line > one.line ? `${one.file}:${one.line}-${one.end_line}` : `${one.file}:${one.line}`;
}
