export const briefKey = (field: string) => `brief.${field}`;

export function withBriefKeys(input: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  const { brief, ...rest } = input;
  if (!brief || typeof brief !== 'object') return input;
  const given = Object.entries(brief).flatMap(([field, value]) => (fields.includes(field) && typeof value === 'string' && value.trim() ? [[briefKey(field), value] as const] : []));
  return { ...rest, ...Object.fromEntries(given) };
}
