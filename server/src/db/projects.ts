import { asc, eq, inArray, like, or } from 'drizzle-orm';
import { currentKey } from './chat.js';
import { announce } from '../platform/bus.js';
import { newId } from './core.js';
import { orm } from './connection.js';
import { deleteTask } from './tasks.js';
import { projects, settings, tasks, type Project } from './schema/index.js';

type ProjectChange = Partial<Omit<Project, 'id' | 'created'>>;

export const listProjects = (): Project[] => orm.select().from(projects).orderBy(asc(projects.created)).all();
export const getProject = (id: string): Project | undefined => orm.select().from(projects).where(eq(projects.id, id)).get();
export function createProject(p: Pick<Project, 'name' | 'repo_path' | 'base_branch' | 'slots'>): Project {
  const project = orm.insert(projects).values({ id: newId(), name: p.name, repo_path: p.repo_path, base_branch: p.base_branch, slots: p.slots, created: Date.now() }).returning().get();
  announce({ type: 'state', area: 'projects' });
  return project;
}
export function updateProject(id: string, f: ProjectChange) {
  if (Object.keys(f).length) orm.update(projects).set(f).where(eq(projects.id, id)).run();
  announce({ type: 'state', area: 'projects' });
}

export function deleteProject(id: string) {
  for (const t of orm.select({ id: tasks.id }).from(tasks).where(eq(tasks.project_id, id)).all()) deleteTask(t.id);
  orm.transaction((tx) => {
    tx.delete(settings).where(or(inArray(settings.key, [`chat_session:${id}`]), like(settings.key, `${currentKey(id, '')}%`))).run();
    tx.delete(projects).where(eq(projects.id, id)).run();
  });
  announce({ type: 'state', area: 'projects' });
}
