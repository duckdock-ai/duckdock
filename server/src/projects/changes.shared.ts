export const CHANGE_MODES = ['working', 'branch', 'step'] as const;
export type ChangeMode = (typeof CHANGE_MODES)[number];
export type ChangeKind = 'added' | 'modified' | 'deleted';
export interface ChangedFile { path: string; status: ChangeKind; additions: number; deletions: number; stamp: string }
export const GONE_STAMP = 'deleted';
export interface Changes { mode: ChangeMode; branch: string; base: string; files: ChangedFile[]; cut: boolean }
export interface FileChange { path: string; before: string | null; after: string | null; binary: boolean; cut: boolean }
