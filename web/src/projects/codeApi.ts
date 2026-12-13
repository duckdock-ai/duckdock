import { api } from '../platform/api';

export { CHANGE_MODES, type ChangeKind, type ChangeMode, type ChangedFile, type Changes, type FileChange } from '../../../server/src/projects/changes.shared';

export interface Entry { name: string; path: string; dir: boolean; size: number }
export interface Folder { path: string; entries: Entry[]; cut: boolean }
export interface FileText { path: string; text: string; lines: number; size: number; cut: boolean; binary: boolean }
export interface Source { projectId: string; copy: string }

export const run = <T,>(name: string, input: object) => api<{ output: T }>(`/commands/${name}`, 'POST', input).then((r) => r.output);
export const sourceInput = ({ projectId, copy }: Source) => ({ project_id: projectId, ...(copy ? { task_id: copy } : {}) });
export const CODE_THEMES = { dark: 'pierre-dark', light: 'pierre-light' } as const;
export const CODE_LOOK = ':host { --diffs-bg: var(--color-background-surface); --diffs-font-family: var(--font-family-code); --diffs-font-size: 13.5px; --diffs-line-height: 23px; }';

export interface Finding { file: string; line: number | null; severity: string; text: string }
export const findingsOn = (findings: Finding[], path: string) => findings.filter((one) => one.file === path || one.file.endsWith(`/${path}`));
