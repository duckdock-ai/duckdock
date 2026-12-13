export const shown = (value: unknown): string => (typeof value === 'string' ? value : value === undefined || value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value));

export function heldAt(held: unknown, path: string): unknown {
  let at: unknown = held;
  for (const key of path.split('.')) {
    if (typeof at !== 'object' || at === null) return undefined;
    at = Array.isArray(at) ? at[Number(key)] : Object.entries(at).find(([name]) => name === key)?.[1];
  }
  return at;
}

export const valueAt = (held: unknown, path: string): string => shown(heldAt(held, path));
