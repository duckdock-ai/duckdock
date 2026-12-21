import { getSetting, listProjects, keepsForItself, putView, setBookkeeping, updateProject } from '../db.js';
import { m } from '../platform/i18n.js';
import { BUG, parseProperties, TYPE, typeProperty } from '../fields/properties.js';
import { TASKS, viewSettings } from './viewCommands.js';

const GIVEN = 'task_types_given';
keepsForItself(GIVEN);

export function addBugsView(projectId: string): void {
  putView({ project_id: projectId, collection: TASKS, name: m().viewBugs, settings: JSON.stringify(viewSettings.parse({ filter: { and: [{ property: TYPE, op: 'is', value: BUG }] } })) });
}

export function upgradeTaskTypes(): void {
  if (getSetting(GIVEN)) return;
  for (const p of listProjects()) {
    const own = p.properties ? parseProperties(p.properties) : undefined;
    if (own && !own.some((x) => x.id === TYPE)) updateProject(p.id, { properties: JSON.stringify([...own, typeProperty()]) });
    addBugsView(p.id);
  }
  setBookkeeping(GIVEN, String(Date.now()));
}
