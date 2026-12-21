export interface Touched { files: string[]; told: string[]; behind: string[]; at: number }
export const NOTHING_TOUCHED: Touched = { files: [], told: [], behind: [], at: 0 };

const stored = (text: string | undefined): unknown => { try { return JSON.parse(text || '{}'); } catch { return undefined; } };
const strings = (value: unknown, key: string): string[] => {
  const list: unknown = value && typeof value === 'object' ? Reflect.get(value, key) : undefined;
  return Array.isArray(list) ? list.filter((one): one is string => typeof one === 'string') : [];
};
export function taskTouched(task: { touched?: string }): Touched {
  const value = stored(task.touched);
  const at: unknown = value && typeof value === 'object' ? Reflect.get(value, 'at') : undefined;
  return { files: strings(value, 'files'), told: strings(value, 'told'), behind: strings(value, 'behind'), at: typeof at === 'number' ? at : 0 };
}

const SCOPE_SPLIT = /[\s,;`'"()[\]{}<>|]+/;
const TRAILING = /[.:!?]+$/;
const GLOB_AT = /[*?]/;
const FOLDER_LIKE = /^[\w@.-]+(\/[\w@.-]*)+$/;
const FILE_LIKE = /^[\w@-][\w@.-]+\.[a-z0-9]{1,8}$/i;
const pathOf = (token: string): string | null => {
  const glob = token.search(GLOB_AT);
  const cut = (glob >= 0 ? token.slice(0, glob) : token).replace(TRAILING, '').replace(/^\.\//, '');
  const path = cut.replace(/\/+$/, '');
  if (!path || path === '.' || path.startsWith('..') || path.startsWith('/')) return null;
  return FOLDER_LIKE.test(cut) || FILE_LIKE.test(path) ? path : null;
};
export function scopePaths(scope: string): string[] {
  return [...new Set(scope.split(SCOPE_SPLIT).flatMap((token) => pathOf(token) ?? []))];
}

const trimmed = (path: string) => path.replace(/\/+$/, '');
export function pathsMeet(a: string, b: string): boolean {
  const one = trimmed(a);
  const two = trimmed(b);
  return one === two || one.startsWith(`${two}/`) || two.startsWith(`${one}/`);
}
const narrower = (a: string, b: string): string => (trimmed(a).length >= trimmed(b).length ? a : b);
export function sharedPaths(a: string[], b: string[]): string[] {
  return [...new Set(a.flatMap((one) => b.filter((two) => pathsMeet(one, two)).map((two) => narrower(one, two))))].sort();
}
export const QUEUE_OVERLAPS = ['apart', 'together'] as const;
export type QueueOverlaps = (typeof QUEUE_OVERLAPS)[number];
export const touchedPaths = (touched: Touched, scope: string): string[] => (touched.files.length ? touched.files : scopePaths(scope));
