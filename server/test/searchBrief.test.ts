import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { anthropicAnswer, fakeModel } from './kit/model.js';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const TEST_WITHIN_MS = 120_000;
const WAIT_MS = 90_000;
const idShape = z.object({ id: z.string() });
const asked = z.object({ tools: z.array(z.object({ name: z.string() })).optional(), messages: z.array(z.object({ role: z.string(), content: z.union([z.string(), z.array(z.object({ type: z.string(), text: z.string().optional() }))]) })) });

const model = fakeModel([], anthropicAnswer('Done.'));
let dock: Instance;
let repo: string;

beforeAll(async () => { dock = await startInstance(); repo = repository({ 'README.md': 'x\n' }); }, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); model.stop(); rmSync(repo, { recursive: true, force: true }); });

const firstRequest = () => {
  const request = model.seen.find((one) => one.path.endsWith('/messages'));
  return request ? asked.parse(request.body) : undefined;
};
const textOf = (content: z.infer<typeof asked>['messages'][number]['content'] | undefined): string => (typeof content === 'string' ? content : (content ?? []).map((part) => part.text ?? '').join(''));

test('a run without a web search tool is not told to search the web', async () => {
  const projectId = (await dock.call('project.create', { repo_path: repo, name: 'No search' }, idShape)).id;
  const connection = (await dock.call('connection.create', { name: 'Own address', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: model.url, models: 'fake' }, idShape)).id;
  const db = new Database(join(dock.home, 'duckdock.db'));
  db.run('UPDATE connections SET ok = 1, checked = ? WHERE id = ?', [Date.now(), connection]);
  db.close();
  const agent = (await dock.call('agent.create', { name: 'Reader', read_only: true, runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape)).id;
  await dock.call('task.create', { project_id: projectId, title: 'Read up', description: 'Read the README.', agent_id: agent, start: true }, idShape);
  const request = await until(async () => firstRequest(), WAIT_MS, 'the agent to be asked');
  const tools = (request.tools ?? []).map((tool) => tool.name);
  expect(tools).not.toContain('WebSearch');
  const sent = textOf(request.messages[0]?.content);
  expect(sent).toContain('DuckDock asks the person');
  expect(sent).not.toContain('WebSearch');
}, TEST_WITHIN_MS);
