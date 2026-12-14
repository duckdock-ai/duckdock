import { expect, test } from 'bun:test';
import { createProject, createTask, setTask } from '../src/db.js';
import { OPEN_EPIC_DAYS, OPEN_EPICS_LINE, openEpicsLine } from '../src/chat/openEpics.js';
import { DAY_MS } from '../src/platform/units.js';

const NOW = Date.now();
const project = createProject({ name: 'Open epics', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const epicMoved = (title: string, daysAgo: number) => {
  const epic = createTask({ project_id: project.id, title, kind: 'epic' });
  setTask(epic.id, { updated: NOW - daysAgo * DAY_MS }, false);
  return epic;
};

test('the open epics line names the freshest epics with their progress, and leaves out done and stale ones', () => {
  expect(openEpicsLine(project.id, NOW)).toBe('');
  const payments = epicMoved('Payments', 2);
  const lost = createTask({ project_id: project.id, title: 'Where webhooks are lost', parent_id: payments.id });
  setTask(lost.id, { status: 'done', updated: NOW - 2 * DAY_MS }, false);
  const choose = createTask({ project_id: project.id, title: 'Choose the queue', parent_id: payments.id });
  setTask(choose.id, { status: 'review', updated: NOW - 2 * DAY_MS }, false);
  setTask(payments.id, { updated: NOW - 2 * DAY_MS }, false);
  for (let i = 0; i < OPEN_EPICS_LINE; i += 1) epicMoved(`Fresh ${i}`, 0);
  epicMoved('Stale', OPEN_EPIC_DAYS + 1);
  const closed = epicMoved('Closed', 0);
  setTask(closed.id, { status: 'done', updated: NOW }, false);
  const line = openEpicsLine(project.id, NOW);
  expect(line.startsWith(`Open epics: "Fresh`)).toBe(true);
  expect(line).toContain('and 1 more');
  expect(line).not.toContain('Payments');
  expect(line).not.toContain('Stale');
  expect(line).not.toContain('Closed');
  setTask(payments.id, { updated: NOW }, false);
  expect(openEpicsLine(project.id, NOW)).toContain(`"Payments" (id ${payments.id}; 1/2 done; waiting for you: "Choose the queue"; last move today)`);
});
