import type { TaskEvent } from './api';

export interface CallDetail { tool?: string; input?: Record<string, unknown> | null; ok?: boolean; ms?: number; output?: string; images?: string[]; app?: unknown }
export const detailOf = (e: TaskEvent): CallDetail | null => { try { return e.detail ? JSON.parse(e.detail) : null; } catch { return null; } };
export const SUBAGENT_EVENT = 'subagent';
