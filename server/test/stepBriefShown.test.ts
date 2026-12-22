import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { BRIEF_EVENT, briefOf } from '../src/flows/stepBrief.shared.js';
import { anthropicAnswer, fakeModel } from './kit/model.js';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const TEST_WITHIN_MS = 120_000;
const WAIT_MS = 90_000;
const SEPARATOR = '\n\n---\n\n';
const idShape = z.object({ id: z.string() });
const eventsShape = z.array(z.object({ kind: z.string(), actor: z.string(), text: z.string(), detail: z.string().nullish() }));
const asked = z.object({ messages: z.array(z.object({ role: z.string(), content: z.union([z.string(), z.array(z.object({ type: z.string(), text: z.string().optional() }))]) })) });

const model = fakeModel([], anthropicAnswer('Done.'));
let dock: Instance;
let repo: string;

beforeAll(async () => { dock = await startInstance(); repo = repository({ 'README.md': 'x\n' }); }, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); model.stop(); rmSync(repo, { recursive: true, force: true }); });

const firstMessage = (): string | undefined => {
  const request = model.seen.find((one) => one.path.endsWith('/messages'));
  const content = request ? asked.parse(request.body).messages[0]?.content : undefined;
  if (typeof content === 'string') return content;
  return content?.map((part) => part.text ?? '').join('');
};

test('the brief a step agent was sent is kept on the task word for word, with the context sent before it', async () => {
  const projectId = (await dock.call('project.create', { repo_path: repo, name: 'Brief' }, idShape)).id;
  await dock.call('project.update', { id: projectId, isolation: 'off' }, z.unknown());
  const connection = (await dock.call('connection.create', { name: 'Fake model', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: model.url, models: 'fake' }, idShape)).id;
  const db = new Database(join(dock.home, 'duckdock.db'));
  db.run('UPDATE connections SET ok = 1, checked = ? WHERE id = ?', [Date.now(), connection]);
  db.close();
  const agent = (await dock.call('agent.create', { name: 'Brief reader', read_only: true, runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape)).id;
  const description = 'Read the README and say what the project is.\n\nKeep it to one line.';
  const task = await dock.call('task.create', { project_id: projectId, title: 'Say what the project is', description, agent_id: agent, start: true }, idShape);
  const sent = await until(async () => firstMessage(), WAIT_MS, 'the agent to be asked');
  const brief = await until(async () => (await dock.get(`/api/tasks/${task.id}/events`, eventsShape)).find((one) => one.kind === BRIEF_EVENT), WAIT_MS, 'the brief to be kept');
  const kept = briefOf(brief.detail);
  expect(brief.actor).toBe('Brief reader');
  expect(brief.text).toContain(description);
  expect(kept?.context).toBeTruthy();
  expect(sent.endsWith(`${kept?.context}${SEPARATOR}${brief.text}`)).toBe(true);
}, TEST_WITHIN_MS);
