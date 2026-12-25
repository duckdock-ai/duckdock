import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { createProject, mapStateOf } from '../src/db.js';
import { run } from '../src/platform/command.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { taskContext } from '../src/tasks/taskContext.js';
import { estimateTokens } from '../src/map/budget.js';
import { MAX_FILES, SLICE_TOKENS } from '../src/map/mapSlice.js';
import { anthropicAnswer, fakeModel } from './kit/model.js';
import { repository } from './kit/git.js';
import { startApp, type App } from './kit/app.js';
import { until } from './kit/wait.js';

const TEST_WITHIN_MS = 30_000;
const WAIT_MS = 20_000;
const MANY_FILES = 14;
const operator = { kind: 'operator' } as const;
const idShape = z.object({ id: z.string() });
const asked = z.object({ messages: z.array(z.object({ role: z.string(), content: z.union([z.string(), z.array(z.object({ type: z.string(), text: z.string().optional() }))]) })) });

const SHOP = {
  'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, module: 'esnext', moduleResolution: 'bundler', target: 'esnext' }, include: ['src', 'test'] }),
  'src/pricing/rules.ts': 'export const DISCOUNT_FROM = 100;\n\nexport function discountFor(subtotal: number): number {\n  return subtotal >= DISCOUNT_FROM ? subtotal / 10 : 0;\n}\n',
  'src/pricing/total.ts': "import { discountFor } from './rules.js';\n\nexport function totalOf(subtotal: number): number {\n  return subtotal - discountFor(subtotal);\n}\n",
  'src/ui/banner.ts': "export const bannerText = (name: string): string => `Hello ${name}`;\n",
  'test/total.test.ts': "import { expect, test } from 'bun:test';\nimport { totalOf } from '../src/pricing/total.js';\n\ntest('total', () => expect(totalOf(10)).toBe(10));\n",
};
const DISCOUNT_TASK = { title: 'The discount starts above 100', description: 'An order of exactly 100 got the discount too; it should start only above 100.' };

const model = fakeModel([], anthropicAnswer('Done.'));
let dock: App;
const repos: string[] = [];
beforeAll(async () => { dock = await startApp(); }, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); model.stop(); for (const repo of repos) rmSync(repo, { recursive: true, force: true }); });

const repoOf = (files: Record<string, string>): string => { const repo = repository(files); repos.push(repo); return repo; };
const firstMessage = (): string | undefined => {
  const request = model.seen.find((one) => one.path.endsWith('/messages'));
  const content = request ? asked.parse(request.body).messages[0]?.content : undefined;
  if (typeof content === 'string') return content;
  return content?.map((part) => part.text ?? '').join('');
};

test('a task in a project whose map was never built gets the map built and the places ranked by its words', async () => {
  const project = createProject({ name: 'Unbuilt shop', repo_path: repoOf(SHOP), base_branch: 'main', slots: 1 });
  expect(mapStateOf(project.id)?.built_at ?? 0).toBe(0);
  const task = run(taskCreate, { project_id: project.id, ...DISCOUNT_TASK }, operator);
  const context = await taskContext(task.id);
  const slice = context.slice(context.indexOf('## Where this task lands in the code'));
  expect(slice).toContain('## Where this task lands in the code');
  expect(slice.indexOf('- src/pricing/rules.ts (area ·/pricing; used by src/pricing/total.ts)')).toBeGreaterThan(0);
  expect(slice).toContain('  3: export function discountFor(subtotal: number): number {');
  expect(slice).toContain('- Tests that reach these files: test/total.test.ts');
  expect(slice).not.toContain('src/ui/banner.ts');
}, TEST_WITHIN_MS);

test('the slice keeps to its budget and its number of files when many files match the words', async () => {
  const files = Object.fromEntries(Array.from({ length: MANY_FILES }, (_, at) => [`src/discount${at}/discount.ts`, `export function discountRule${at}(subtotal: number): number {\n  return subtotal > ${at} ? subtotal : 0;\n}\n`]));
  const project = createProject({ name: 'Many discounts', repo_path: repoOf(files), base_branch: 'main', slots: 1 });
  const task = run(taskCreate, { project_id: project.id, ...DISCOUNT_TASK }, operator);
  const context = await taskContext(task.id);
  const slice = context.slice(context.indexOf('## Where this task lands in the code'));
  const listed = slice.split('\n').filter((line) => line.startsWith('- src/'));
  expect(listed.length).toBeGreaterThan(0);
  expect(listed.length).toBeLessThanOrEqual(MAX_FILES);
  expect(estimateTokens(slice.split('\n\n')[0] ?? '')).toBeLessThanOrEqual(SLICE_TOKENS);
}, TEST_WITHIN_MS);

test('the first message of a task agent carries the ranked places before the task itself', async () => {
  const projectId = (await dock.call('project.create', { repo_path: repoOf(SHOP), name: 'Shop' }, idShape)).id;
  await dock.call('project.update', { id: projectId, isolation: 'off' }, z.unknown());
  const connection = (await dock.call('connection.create', { name: 'Fake model', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: model.url, models: 'fake' }, idShape)).id;
  const db = new Database(join(dock.home, 'duckdock.db'));
  db.run('UPDATE connections SET ok = 1, checked = ? WHERE id = ?', [Date.now(), connection]);
  db.close();
  const agent = (await dock.call('agent.create', { name: 'Map reader', read_only: true, runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape)).id;
  await dock.call('task.create', { project_id: projectId, ...DISCOUNT_TASK, agent_id: agent, start: true }, idShape);
  const sent = await until(async () => firstMessage(), WAIT_MS, 'the agent to be asked');
  const slice = sent.indexOf('## Where this task lands in the code');
  expect(slice).toBeGreaterThanOrEqual(0);
  expect(sent.indexOf('- src/pricing/rules.ts', slice)).toBeGreaterThan(slice);
  expect(sent.indexOf(`# Task: ${DISCOUNT_TASK.title}`)).toBeGreaterThan(slice);
}, TEST_WITHIN_MS);
