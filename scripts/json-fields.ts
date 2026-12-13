export type Fields = Record<string, unknown>;

export const fields = (value: unknown, what: string): Fields => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${what} is not an object`);
  return value as Fields;
};

export const rows = (value: unknown, what: string): Fields[] => {
  if (!Array.isArray(value)) throw new Error(`${what} is not a list`);
  return value.map((row) => fields(row, what));
};

export const text = (value: unknown): string => (typeof value === 'string' ? value : '');
