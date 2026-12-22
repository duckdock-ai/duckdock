import { asc, desc, eq, ne } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import './core.js';
import { orm } from './connection.js';
import { processes, type TaskProcess } from './schema/index.js';

export { END_REASONS, PROCESS_STATES, type EndReason, type ProcessState, type TaskProcess } from './schema/index.js';
const changed = () => announce({ type: 'state' });
export const getProcess = (id: string): TaskProcess | undefined => orm.select().from(processes).where(eq(processes.id, id)).get();
export const liveProcesses = (): TaskProcess[] => orm.select().from(processes).where(ne(processes.state, 'ended')).orderBy(asc(processes.started)).all();
export const endedProcesses = (): TaskProcess[] => orm.select().from(processes).where(eq(processes.state, 'ended')).orderBy(desc(processes.ended)).all();
export const taskProcesses = (taskId: string): TaskProcess[] => orm.select().from(processes).where(eq(processes.task_id, taskId)).orderBy(asc(processes.started)).all();
export function addProcess(p: Omit<TaskProcess, 'state' | 'reason' | 'exit_code' | 'exit_signal' | 'ended'>): TaskProcess {
  const added = orm.insert(processes).values({ ...p, state: 'running' }).returning().get();
  changed();
  return added;
}
export function setProcess(id: string, fields: Partial<Pick<TaskProcess, 'state' | 'reason' | 'exit_code' | 'exit_signal' | 'ended' | 'port'>>) {
  if (Object.keys(fields).length) orm.update(processes).set(fields).where(eq(processes.id, id)).run();
  changed();
}
export function removeProcess(id: string) {
  orm.delete(processes).where(eq(processes.id, id)).run();
  changed();
}
