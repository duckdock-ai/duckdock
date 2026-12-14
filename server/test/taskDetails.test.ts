import { expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { addEvent, createProject, createTask, getTask, noteReport, setTask } from '../src/db.js';
import { taskDetails } from '../src/chat/leadDesk.js';

const project = createProject({ name: 'Details', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const LONG = 'x'.repeat(2000);

test('task details give the summary, why the task waits and the last five events cut short; more on request', () => {
  const made = createTask({ project_id: project.id, title: 'Long feed' });
  setTask(made.id, { status: 'review' });
  for (let i = 0; i < 30; i += 1) addEvent(made.id, 'agent', 'Coder', `step ${i} ${LONG}`);
  noteReport(made.id, { held: { ts: Date.now(), text: 'The check failed twice.' }, work: { by: 'Coder', ts: Date.now(), summary: 'Fixed the parser.', criteria: [], unfinished: '', checks: [] } });
  const task = getTask(made.id) ?? made;
  const shown = taskDetails(task);
  expect(shown.events).toHaveLength(5);
  expect(shown.events[0]).toContain('step 25');
  expect(shown.events.every((line) => line.length < 400)).toBe(true);
  expect(shown.summary).toBe('Fixed the parser.');
  expect(shown.waits).toBe('held');
  expect(shown.why).toBe('The check failed twice.');
  expect(taskDetails(task, 12).events).toHaveLength(12);
});
