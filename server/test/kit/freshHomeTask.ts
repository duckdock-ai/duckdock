import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const MODEL_URL = process.env.FAKE_MODEL_URL ?? '';
const WAIT_STEP_MS = 20;
const repo = mkdtempSync(join(tmpdir(), 'duckdock-fresh-repo-'));
const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { cwd: repo, env: { ...process.env, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@t' } });
git('init', '-q', '-b', 'main');
await Bun.write(join(repo, 'README.md'), 'fresh\n');
git('add', '.');
git('commit', '-q', '-m', 'start');

const { openDatabase, createProject, listAgents, listConnections, getTask } = await import('../../src/db.js');
openDatabase();
await import('../../src/plugins/core/index.js');
await import('../../src/flows/dispatcher.js');
const { run } = await import('../../src/platform/command.js');
const { connectionCreate } = await import('../../src/agents/connectionCommands.js');
const { checkConnection } = await import('../../src/agents/connections.js');
const { taskCreate } = await import('../../src/tasks/taskCommands.js');

const before = listConnections().map((c) => c.name);
const operator = { kind: 'operator' } as const;
const made = await run(connectionCreate, { name: 'Own server', runtime: 'duckdock', provider: 'openai-compatible', auth: 'endpoint', base_url: `${MODEL_URL}/v1`, models: 'own-model' }, operator);
await checkConnection(made.id);
const coder = listAgents().find((a) => a.seed === 'coder');
const project = createProject({ name: 'Fresh', repo_path: repo, base_branch: 'main', slots: 1 });
const task = await run(taskCreate, { project_id: project.id, title: 'Say hello', description: 'Write HELLO.md', agent_id: coder?.id ?? null, start: true }, operator);
const asked = async (): Promise<boolean> => z.boolean().parse(await fetch(`${MODEL_URL}/asked`).then((r) => r.json()));
const working = () => ['ready', 'running'].includes(getTask(task.id)?.status ?? '');
while (working() && !(await asked())) await Bun.sleep(WAIT_STEP_MS);
console.log(JSON.stringify({ before, agents: listAgents().map((a) => ({ name: a.name, runtime: a.runtime, connection_id: a.connection_id })), status: getTask(task.id)?.status }));
rmSync(repo, { recursive: true, force: true });
process.exit(0);
