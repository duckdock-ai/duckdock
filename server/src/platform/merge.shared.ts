export const MERGE_METHODS = ['merge', 'squash', 'rebase', 'ff'] as const;
export type MergeMethod = (typeof MERGE_METHODS)[number];
export const CLEANUPS = ['removed', 'kept', 'kept-dirty'] as const;
export type Cleanup = (typeof CLEANUPS)[number];
export interface MergedFile { path: string; added: number | null; removed: number | null }
export interface Delivered { into: string; method: MergeMethod; branch: string; before: string; after: string; files: MergedFile[]; cleanup: Cleanup; at: number }
export const mergeMethodOf = (text: string | undefined): MergeMethod => MERGE_METHODS.find((method) => method === text) ?? 'merge';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFile = (value: unknown): value is MergedFile => isRecord(value) && typeof value.path === 'string';
const isDelivered = (value: unknown): value is Delivered => isRecord(value) && typeof value.into === 'string' && typeof value.before === 'string' && typeof value.after === 'string'
  && typeof value.branch === 'string' && MERGE_METHODS.some((method) => method === value.method) && CLEANUPS.some((cleanup) => cleanup === value.cleanup)
  && Array.isArray(value.files) && value.files.every(isFile);

export function deliveredOf(text: string | undefined): Delivered | null {
  if (!text) return null;
  try { const value: unknown = JSON.parse(text); return isDelivered(value) ? value : null; } catch { return null; }
}
