import './kit/core.js';
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { createAgent, createConnection, createProject, createTask, getTask, lastEndedRun, listEvents, openNoticesOf, runningTasks, setConnection, setTask, updateProject, type Task } from '../src/db.js';
import { sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import { tick } from '../src/flows/dispatcher.js';
import { applyDefaultRules, seedRuleSets } from '../src/flows/ruleCommands.js';
import { fakeModel, json } from './kit/model.js';
import { repository } from './kit/git.js';
import { until } from './kit/wait.js';
import '../src/flows/rules.js';

const TEST_WITHIN_MS = 60_000;
const DENIED_OUTPUT = 'error: bun is unable to write files to tempdir: PermissionDenied';
const model = fakeModel([], json(200, { data: [{ id: 'fake', type: 'model' }] }));

beforeAll(() => { seedRuleSets(); });
afterAll(() => { model.stop(); });

function projectPreparing(name: string, command: string | ((repo: string) => string), isolation: 'on' | 'off') {
  const connection = createConnection({ name: `${name} account`, runtime: 'duckdock', provider: 'custom', auth: 'endpoint', base_url: model.url, models: 'fake' });
  setConnection(connection.id, { ok: 1, checked: Date.now() });
  const agent = createAgent({ name: `${name} worker`, runtime: 'duckdock', connection_id: connection.id, model: 'fake' });
  const repo = repository({ 'README.md': `${name}\n` });
  const project = createProject({ name, repo_path: repo, base_branch: 'main', slots: 1 });
  updateProject(project.id, { prepare_command: typeof command === 'string' ? command : command(repo), isolation });
  applyDefaultRules(project.id);
  const task = createTask({ project_id: project.id, title: `${name} task`, agent_id: agent.id });
  setTask(task.id, { status: 'ready' });
  return { project, task };
}
const ended = (task: Task) => until(async () => (lastEndedRun(task.id) && !runningTasks(task.project_id).length ? getTask(task.id) : undefined), TEST_WITHIN_MS, 'the run to end');
const feedOf = (task: Task) => listEvents(task.id).map((e) => e.text).join('\n');

test('a preparation that fails with a denied write is the task\'s own failure, not a refused account, and holds nothing', async () => {
  const { project, task } = projectPreparing('Denied write', `echo "${DENIED_OUTPUT}"; exit 1`, 'off');
  tick();
  const now = await ended(task);
  expect(lastEndedRun(task.id)?.failure).toBe('unknown');
  expect(now.problem_id).toBeNull();
  expect(openNoticesOf(project.id).filter((notice) => notice.kind === 'problem')).toEqual([]);
  expect(feedOf(task)).toContain('Preparing the working copy failed');
}, TEST_WITHIN_MS);

test.if(sandboxReady())('a preparation the sandbox stops from writing into a place it may only read says the sandbox refused the write', async () => {
  const { task } = projectPreparing('Sandboxed write', (repo) => `touch ${join(repo, '.git', 'made')}`, 'on');
  tick();
  await ended(task);
  expect(feedOf(task)).toContain('The sandbox refused a write');
}, TEST_WITHIN_MS);

test.if(sandboxReady())('a sandboxed preparation fills the package caches of its project', async () => {
  const { task } = projectPreparing('Caches', 'for place in "$BUN_INSTALL_CACHE_DIR" "$npm_config_cache" "$PIP_CACHE_DIR" "$UV_CACHE_DIR" "$GOMODCACHE"; do mkdir -p "$place" && touch "$place/kept" || exit 1; done; echo "caches $((2 * 3)) written"; exit 3', 'on');
  tick();
  await ended(task);
  expect(feedOf(task)).toContain('caches 6 written');
}, TEST_WITHIN_MS);
