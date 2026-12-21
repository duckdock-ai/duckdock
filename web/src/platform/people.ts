import { api } from './api';
import { sharedLoad, useShared } from './sharedLoad';

export const PEOPLE_EVENT = 'duckdock-people';
export type PeopleMode = 'local' | 'shared';
export interface Role { id: string; name: string; effects: string[]; manage: boolean }
type PresenceState = 'active' | 'idle' | 'offline';
export interface Whereabouts { project_id: string; view: string; task: string | null }
export interface Person { id: string; name: string; role: string; created: number; last_seen: number; disabled: number; pending: number; here: boolean; presence: PresenceState; where: Whereabouts | null }
export interface LogEntry { id: number; ts: number; by: string; action: string; subject: string; detail: string }
interface Invite { id: string; role: string; note: string; created: number; expires: number }
export interface People { mode: PeopleMode; roles: Role[]; people: Person[]; invites: Invite[]; log: LogEntry[] }

const PEOPLE_KEY = 'people';
const peopleList = sharedLoad(() => api<People>('/people'), [PEOPLE_EVENT]);
export const reloadPeople = () => peopleList.reload(PEOPLE_KEY);
export const usePeopleList = (enabled = true): People | null => useShared(peopleList, enabled ? PEOPLE_KEY : null).value ?? null;
