export const isText = (x: unknown): x is string => typeof x === 'string';
export const recordOf = (x: unknown): Record<string, unknown> | null => (typeof x === 'object' && x !== null && !Array.isArray(x) ? Object.fromEntries(Object.entries(x)) : null);
export function parsedRecord(text: string): Record<string, unknown> | null {
  try { return recordOf(JSON.parse(text)); } catch { return null; }
}
