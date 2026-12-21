import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, listEvents, listTasks, openConversation, setTask, updateConversation } from '../src/db.js';
import { signedBy } from '../src/people/people.ee.js';
import { dockTools } from '../src/chat/leadTools.js';
import { run } from '../src/platform/command.js';
import { present } from '../src/platform/present.shared.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { scopePaths } from '../src/shapes/touched.shared.js';

const operator = { kind: 'operator' } as const;
const project = createProject({ name: 'Shop', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-overlap-')), base_branch: 'main', slots: 1 });
function leadTool(name: string, args: Record<string, unknown>) {
  const conversation = openConversation(project.id, signedBy());
  updateConversation(conversation.id, { mode: 'auto' });
  const tools = dockTools(project, { text: '', images: [], asked: true }, new AbortController().signal, { ...conversation, mode: 'auto' });
  return present(tools.find((one) => one.name === name), name).run(args);
}
const said = async (answer: unknown) => JSON.stringify(await answer);
const brief = (scope: string) => ({ objective: 'Why.', deliver: 'A change.', scope, check: 'Tests pass.' });
const leadBrief = (title: string, write_scope: string) => ({ title, description: 'Context.', changes_files: true, route_reason: 'It changes code.', objective: 'Why.', deliver: 'A change.', write_scope, check: 'Tests pass.' });
function running(title: string, scope: string) {
  const made = run(taskCreate, { project_id: project.id, title, brief: brief(scope) }, operator);
  return setTask(made.id, { status: 'running' }) ?? made;
}
const titled = (title: string) => listTasks().find((one) => one.title === title);

test('the lead hears which running task already changes the files a new task will change', async () => {
  const cart = running('Rework the cart totals', 'src/cart/');
  const answer = await said(leadTool('create_task', leadBrief('Round the cart totals', 'src/cart/total.ts, docs/')));
  expect(answer).toContain('overlaps');
  expect(answer).toContain(cart.id);
  expect(answer).toContain('src/cart/total.ts');
  const made = titled('Round the cart totals');
  expect(made && listEvents(made.id).some((event) => event.text.includes('Rework the cart totals') && event.text.includes('src/cart/total.ts'))).toBe(true);
});

test('a task that already waits for the other one through needs is not an overlap', async () => {
  const search = running('Index the catalogue', 'src/search/');
  const answer = await said(leadTool('create_task', { ...leadBrief('Rank the catalogue', 'src/search/rank.ts'), needs: [search.id] }));
  expect(answer).not.toContain('overlaps');
});

test('a task in the backlog that never started is not a running or queued one', async () => {
  run(taskCreate, { project_id: project.id, title: 'Someday: billing', brief: brief('src/billing/') }, operator);
  const answer = await said(leadTool('create_task', leadBrief('Billing emails', 'src/billing/mail.ts')));
  expect(answer).not.toContain('overlaps');
});

test('changing the write scope of a task tells the lead about the overlap it makes', async () => {
  const auth = running('Sessions expire', 'src/auth/session.ts');
  run(taskCreate, { project_id: project.id, title: 'Login page copy', brief: brief('web/login/') }, operator);
  const copy = titled('Login page copy');
  const answer = await said(leadTool('update_task', { id: copy?.id ?? '', write_scope: 'web/login/, src/auth/' }));
  expect(answer).toContain(auth.id);
  expect(answer).toContain('src/auth/session.ts');
});

test('the write scope is read as the paths it names, whatever the words around them', () => {
  expect(scopePaths('nothing')).toEqual([]);
  expect(scopePaths('web/src/board/ and `server/src/tasks/*.ts`, README.md.')).toEqual(['web/src/board', 'server/src/tasks', 'README.md']);
  expect(scopePaths('only the cart (src/cart), e.g. totals')).toEqual(['src/cart']);
});
