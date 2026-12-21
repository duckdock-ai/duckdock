import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { LIST, listQuery, refreshList } from './lists';

export const PEOPLE_EVENT = 'duckdock-people';
export type PeopleMode = 'local' | 'shared';
export interface Role { id: string; name: string; effects: string[]; manage: boolean }
type PresenceState = 'active' | 'idle' | 'offline';
export interface Whereabouts { project_id: string; view: string; task: string | null }
export interface Person { id: string; name: string; role: string; created: number; last_seen: number; disabled: number; pending: number; here: boolean; presence: PresenceState; where: Whereabouts | null }
export interface LogEntry { id: number; ts: number; by: string; action: string; subject: string; detail: string }
interface Invite { id: string; role: string; note: string; created: number; expires: number }
export interface People { mode: PeopleMode; roles: Role[]; people: Person[]; invites: Invite[]; log: LogEntry[] }

const peopleQuery = listQuery(LIST.people, [], () => api<People>('/people'));
export const reloadPeople = () => { void refreshList(LIST.people); };
export const usePeopleList = (enabled = true): People | null => useQuery({ ...peopleQuery, enabled }).data ?? null;
