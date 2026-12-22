import { signedBy } from '../src/people/people.ee.js';
import { expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { addChat, createProject, createTask, currentConversation, endRunRow, getProject, listChat, newId, projectSpentSince, RUN_KIND, startRunRow, updateProject } from '../src/db.js';
import { overBudget } from '../src/projects/budget.js';
import { answer } from '../src/chat/chat.js';
import { claudeLead } from './kit/lead.js';
import { conversationRemember } from '../src/chat/remember.js';
import { run } from '../src/platform/command.js';
import { pricedOf, REFERENCE_MODEL } from '../src/agents/prices.js';
import { claudeCodeConnection } from './kit/connections.js';

claudeCodeConnection();

const CACHED_RUN = { tokens_in: 1_000_000, tokens_out: 20_000, cache_read: 900_000, cache_write: 40_000 };
const WEIGHTED = 255_000;
const project = createProject({ name: 'Budget', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const task = createTask({ project_id: project.id, title: 'Read a lot' });
const id = newId();
startRunRow({ id, kind: RUN_KIND.work, projectId: project.id, taskId: task.id, agent: 'Researcher', runtime: 'claude-code', model: '', connectionId: null });
endRunRow(id, 'ok', pricedOf(REFERENCE_MODEL, CACHED_RUN));
const now = () => getProject(project.id) ?? project;

test('a budget weighs tokens by price, so a cached run does not use it up at full weight', () => {
  updateProject(project.id, { daily_budget_tokens: WEIGHTED + 1, task_budget_tokens: WEIGHTED + 1 });
  expect(overBudget(now(), task)).toBe('');
  updateProject(project.id, { daily_budget_tokens: WEIGHTED, task_budget_tokens: 0 });
  expect(overBudget(now(), task)).toContain('daily weighted token limit');
});

test('a spent daily budget stops the lead agent and the memory review before any model call', async () => {
  await answer(now(), currentConversation(project.id, signedBy()), { text: 'hello', images: [] }, new AbortController(), claudeLead());
  expect(listChat(currentConversation(project.id, signedBy()).id).at(-1)?.text).toContain('the lead agent does not answer');
  addChat(project.id, 'user', 'Remember that we deploy on Mondays.', { conversationId: currentConversation(project.id, signedBy()).id });
  const refused = await Promise.resolve(run(conversationRemember, { id: currentConversation(project.id, signedBy()).id }, { kind: 'operator' })).catch((e: unknown) => String(e));
  expect(String(refused)).toContain('the lead agent does not answer');
});

test('a cache write weighs by how long it is kept, as each run reported it, whatever kind of run it is', () => {
  const chatty = createProject({ name: 'Hour cache', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
  const since = Date.now() - 1;
  const lead = newId();
  startRunRow({ id: lead, kind: RUN_KIND.lead, projectId: chatty.id, agent: 'Lead', runtime: 'claude-code', model: '', connectionId: null });
  endRunRow(lead, 'ok', pricedOf(REFERENCE_MODEL, { tokens_in: 1_000, tokens_out: 0, cache_read: 0, cache_write: 1_000, cache_write_hour: 0 }));
  expect(projectSpentSince(chatty.id, since)).toBe(1_250);
  const work = newId();
  startRunRow({ id: work, kind: RUN_KIND.work, projectId: chatty.id, taskId: task.id, agent: 'Coder', runtime: 'claude-code', model: '', connectionId: null });
  endRunRow(work, 'ok', pricedOf(REFERENCE_MODEL, { tokens_in: 1_000, tokens_out: 0, cache_read: 0, cache_write: 1_000, cache_write_hour: 1_000 }));
  expect(projectSpentSince(chatty.id, since)).toBe(3_250);
});
