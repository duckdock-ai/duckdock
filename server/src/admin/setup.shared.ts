export const SETUP_STEPS = ['git', 'agent', 'project', 'terms', 'vectors', 'models', 'browser', 'languages'] as const;
export type SetupStepId = (typeof SETUP_STEPS)[number];
export const RECHECK_PARAM = 'recheck';
export const RECHECK_QUERY = `${RECHECK_PARAM}=true`;
export const SETUP_STATE = { done: 'done', todo: 'todo', optional: 'optional' } as const;
export type SetupState = (typeof SETUP_STATE)[keyof typeof SETUP_STATE];
export type SetupFix = { kind: 'setting'; key: string; value: string; label: string } | { kind: 'command'; command: string; label: string } | { kind: 'run'; name: string; input: Record<string, unknown>; label: string };
export interface SetupItem { name: string; ready: boolean; command: string }
export interface SetupStep { id: SetupStepId; state: SetupState; title: string; required: boolean; value: string; hint: string; checkable: boolean; benefit?: string; fix?: SetupFix | null; items?: SetupItem[] }
export interface SetupStatus { ready: boolean; later: boolean; steps: SetupStep[] }
export interface SetupChecked { ok: boolean; detail: string }
