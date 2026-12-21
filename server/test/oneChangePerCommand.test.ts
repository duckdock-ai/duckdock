import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { projectCreate } from '../src/admin/projectSetup.js';
import { changeUndo } from '../src/admin/changeCommands.js';
import { getProject, recentChanges, rowsOf, summaryOf } from '../src/db.js';
import { run, type Actor } from '../src/platform/command.js';

const operator: Actor = { kind: 'operator' };
const lastSummary = () => { const [last] = recentChanges(1); return last ? summaryOf(rowsOf(last)) : ''; };

test('creating a project is one change named by the project, not by every row it seeds', async () => {
  const project = await run(projectCreate, { name: 'Review goal only' }, operator);
  expect(lastSummary()).toBe('Created project "Review goal only"');
  const undone = run(changeUndo, {}, operator);
  expect(getProject(project.id)).toBeUndefined();
  expect(undone.summary).toBe(`Undone: Created project "Review goal only". The folder DuckDock made for it stays on disk: ${project.repo_path}`);
  expect(existsSync(project.repo_path)).toBe(true);
});

test('rows that belong to a row made in the same change fold into it; rows of their own are counted', () => {
  const made = (table: string, id: string, fields: Record<string, string>) => ({ table, key: { id }, label: fields.name ?? fields.title ?? id, before: null, after: { id, ...fields } });
  const project = made('projects', 'p1', { name: 'Shop' });
  const view = made('views', 'v1', { project_id: 'p1', name: 'Bugs' });
  const task = made('tasks', 't1', { title: 'Write the notes', project_id: 'elsewhere' });
  expect(summaryOf([project, view])).toBe('Created project "Shop"');
  expect(summaryOf([project, view, task])).toBe('Created project "Shop" and 1 more');
});
