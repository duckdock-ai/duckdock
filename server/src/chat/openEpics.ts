import { epicTasks, listProjects, listTasks, type Task } from '../db.js';
import { waitingOf } from '../people/waiting.js';
import { m } from '../platform/i18n.js';
import { DAY_MS } from '../platform/units.js';

export const OPEN_EPICS_LINE = 5;
export const OPEN_EPIC_DAYS = 30;
const TITLES_NAMED = 2;

interface Open { epic: Task; tasks: Task[]; moved: number }
const named = (tasks: Task[]) => tasks.slice(0, TITLES_NAMED).map((t) => t.title);

function openOf(epic: Task): Open {
  const tasks = epicTasks(epic.id);
  return { epic, tasks, moved: Math.max(epic.updated, ...tasks.map((t) => t.updated)) };
}

function said({ epic, tasks, moved }: Open, now: number): string {
  const done = tasks.filter((t) => t.status === 'done').length;
  const projects = [...new Set([epic.project_id, ...tasks.map((t) => t.project_id)])].map((id) => listProjects().find((p) => p.id === id)?.name ?? id);
  const running = named(tasks.filter((t) => t.status === 'running'));
  const waiting = named(tasks.filter((t) => waitingOf(t) !== null));
  return m().openEpic({ title: epic.title, projects, id: epic.id, done, all: tasks.length, running, waiting, days: Math.max(0, Math.floor((now - moved) / DAY_MS)) });
}

export function openEpicsLine(projectId: string, now = Date.now()): string {
  const all = listTasks();
  const holding = new Set(all.flatMap((t) => (t.project_id === projectId && t.parent_id ? [t.parent_id] : [])));
  const open = all
    .filter((t) => (t.project_id === projectId || holding.has(t.id)) && t.kind === 'epic' && t.status !== 'done' && !t.archived)
    .map(openOf)
    .filter((one) => now - one.moved <= OPEN_EPIC_DAYS * DAY_MS)
    .sort((a, b) => b.moved - a.moved);
  const shown = open.slice(0, OPEN_EPICS_LINE);
  return shown.length ? m().openEpics(shown.map((one) => said(one, now)).join('; '), open.length - shown.length) : '';
}
