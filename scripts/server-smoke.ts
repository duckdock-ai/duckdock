import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { z } from 'zod';

const ROOT = resolve(import.meta.dir, '..');
const CLI = join(ROOT, 'cli', 'bin', 'duckdock.mjs');
const SERVER = join(ROOT, 'server', 'src', 'index.ts');
const MODEL = 'smoke-model';
const WORK_FILE = 'SMOKE.md';
const WORK_ASK = `Write ${WORK_FILE} with the word smoke.`;
const READ_ASK = 'Say what README.md is about.';
const WORK_DONE = `Wrote ${WORK_FILE}.`;
const READ_DONE = 'README.md describes a smoke project.';
const LOCAL_HEADER = 'x-duckdock-local';
const LOCAL_KEY = 'local.key';
const POLL_MS = 500;
const FEED_SHOWN = 20;
const READY_WITHIN_MS = 60_000;
const TASK_WITHIN_MS = 180_000;
const STOP_WITHIN_MS = 15_000;
const ANY_PORT = 0;
const FINISHED = ['review', 'done'];
const FAILED = ['failed', 'stopped', 'cancelled', 'blocked'];
const noSandbox = process.platform === 'win32';

const home = mkdtempSync(join(tmpdir(), 'duckdock-smoke-home-'));
const repo = mkdtempSync(join(tmpdir(), 'duckdock-smoke-repo-'));
const port = String(await freePort());
const env = { ...process.env, DUCKDOCK_HOME: home, DUCKDOCK_PORT: port, DUCKDOCK_WEB_PORT: String(await freePort()), DUCKDOCK_NO_DIALOGS: '1', NO_COLOR: '1' };

function step(title: string): void { console.log(`\nsmoke: ${title}`); }
function fail(message: string): never { throw new Error(message); }

async function freePort(): Promise<number> {
  const probe = Bun.serve({ hostname: '127.0.0.1', port: ANY_PORT, fetch: () => new Response() });
  const found = probe.port ?? fail('no free port');
  await probe.stop(true);
  return found;
}

function git(...args: string[]): void {
  const ran = Bun.spawnSync(['git', ...args], { cwd: repo, env: { ...process.env, GIT_AUTHOR_NAME: 'Smoke', GIT_AUTHOR_EMAIL: 'smoke@duckdock.invalid', GIT_COMMITTER_NAME: 'Smoke', GIT_COMMITTER_EMAIL: 'smoke@duckdock.invalid' } });
  if (ran.exitCode !== 0) fail(`git ${args.join(' ')}: ${ran.stderr.toString()}`);
}

const Message = z.object({ role: z.string(), content: z.unknown().optional() }).loose();
const Asked = z.object({ stream: z.boolean().optional(), messages: z.array(Message).default([]) }).loose();
const chunk = (delta: unknown, finish: string | null = null) => ({ id: 'smoke', object: 'chat.completion.chunk', created: 0, model: MODEL, choices: [{ index: 0, delta, finish_reason: finish }] });
const usage = { id: 'smoke', object: 'chat.completion.chunk', created: 0, model: MODEL, choices: [], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } };
const streamed = (chunks: unknown[]) => new Response(`${[...chunks, usage].map((one) => `data: ${JSON.stringify(one)}\n\n`).join('')}data: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
const said = (text: string) => streamed([chunk({ role: 'assistant', content: text }), chunk({}, 'stop')]);
const writeCall = () => streamed([chunk({ role: 'assistant', content: '' }), chunk({ tool_calls: [{ index: 0, id: 'call_write', type: 'function', function: { name: 'Write', arguments: JSON.stringify({ file_path: WORK_FILE, content: 'smoke\n' }) } }] }), chunk({}, 'tool_calls')]);
const modelAsked: string[] = [];

function answer(asked: z.infer<typeof Asked>): Response {
  const whole = JSON.stringify(asked.messages);
  modelAsked.push(whole);
  if (asked.stream !== true) return Response.json({ id: 'smoke', object: 'chat.completion', created: 0, model: MODEL, choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }], usage: usage.usage });
  const toolAnswered = asked.messages.at(-1)?.role === 'tool';
  if (whole.includes(WORK_ASK)) return toolAnswered ? said(WORK_DONE) : writeCall();
  return said(whole.includes(READ_ASK) ? READ_DONE : 'ok');
}

const model = Bun.serve({
  hostname: '127.0.0.1',
  port: ANY_PORT,
  idleTimeout: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path.endsWith('/models')) return Response.json({ object: 'list', data: [{ id: MODEL, object: 'model', created: 0, owned_by: 'smoke' }] });
    if (!path.endsWith('/chat/completions')) return new Response('not here', { status: 404 });
    return answer(Asked.parse(await request.json()));
  },
});

async function duckdock(name: string, input: Record<string, unknown> = {}): Promise<unknown> {
  const ran = Bun.spawn([process.execPath, CLI, 'run', name, '--json', '--input', JSON.stringify(input)], { cwd: ROOT, env, stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([new Response(ran.stdout).text(), new Response(ran.stderr).text(), ran.exited]);
  if (code !== 0) fail(`duckdock run ${name} exited with ${code}: ${out}${err}`);
  return JSON.parse(out);
}

const SetupStep = z.object({ id: z.string(), state: z.string(), value: z.string().optional() });
const Setup = z.object({ ready: z.boolean(), steps: z.array(SetupStep) });
const SETUP_TIMED = 2;
async function timedSetup(recheck: boolean): Promise<number> {
  const started = performance.now();
  const reply = await fetch(`http://127.0.0.1:${port}/api/setup${recheck ? '?recheck=true' : ''}`, { headers: ownKey() });
  Setup.parse(await reply.json());
  return Math.round(performance.now() - started);
}
async function timeSetup(): Promise<void> {
  for (let round = 1; round <= SETUP_TIMED; round++) {
    const plain = await timedSetup(false);
    const recheck = await timedSetup(true);
    console.log(`smoke: setup.status took ${plain} ms, with recheck ${recheck} ms (round ${round})`);
  }
}
const stepState = async (id: string) => Setup.parse(await duckdock('setup.status', {})).steps.find((one) => one.id === id)?.state;
const Made = z.object({ id: z.string() }).loose();
const Agent = z.object({ id: z.string(), seed: z.string().nullable().optional(), read_only: z.number().optional() }).loose();
const Ask = z.object({ id: z.string(), kind: z.string(), task_id: z.string().nullable().optional() }).loose();
const Asks = z.object({ open: z.array(Ask) }).loose();
const CaughtUp = z.object({ task: z.object({ status: z.string() }).loose() }).loose();

const statusOf = async (id: string) => CaughtUp.parse(await duckdock('task.catch_up', { id })).task.status;
const openAsks = async (taskId: string) => Asks.parse(await duckdock('permission.list', {})).open.filter((one) => one.task_id === taskId);
const noQuestion = (taskId: string) => async () => { const asked = await openAsks(taskId); if (asked.length) fail(`task ${taskId} asked: ${asked.map((one) => one.kind).join(', ')}`); };

async function until<T>(what: string, withinMs: number, check: () => T | null | undefined | Promise<T | null | undefined>): Promise<T> {
  const deadline = Date.now() + withinMs;
  while (Date.now() < deadline) {
    const got = await check();
    if (got !== null && got !== undefined) return got;
    await Bun.sleep(POLL_MS);
  }
  return fail(`${what}: not within ${withinMs} ms`);
}

async function explained<T>(taskId: string, waiting: Promise<T>): Promise<T> {
  try { return await waiting; } catch (e) {
    console.error(JSON.stringify(await duckdock('task.catch_up', { id: taskId }), null, 2));
    const feed = z.array(z.object({ kind: z.string(), text: z.string() }).loose()).parse(await fetch(`http://127.0.0.1:${port}/api/tasks/${taskId}/events`, { headers: ownKey() }).then((r) => r.json()));
    for (const one of feed.slice(-FEED_SHOWN)) console.error(`feed ${one.kind}: ${one.text}`);
    throw e;
  }
}

async function finished(taskId: string, onWaiting: () => Promise<void> = async () => {}): Promise<string> {
  return until(`task ${taskId} to finish`, TASK_WITHIN_MS, async () => {
    const status = await statusOf(taskId);
    if (FAILED.includes(status)) fail(`task ${taskId} ended as ${status}: ${JSON.stringify(await duckdock('task.catch_up', { id: taskId }))}`);
    if (FINISHED.includes(status)) return status;
    await onWaiting();
    return null;
  });
}

function ownKey(): Record<string, string> { return { [LOCAL_HEADER]: readFileSync(join(home, LOCAL_KEY), 'utf8').trim() }; }

async function answers(): Promise<boolean> {
  return fetch(`http://127.0.0.1:${port}/healthz`).then((r) => r.ok, () => false);
}

const server = Bun.spawn([process.execPath, SERVER], { cwd: join(ROOT, 'server'), env, stdout: 'inherit', stderr: 'inherit' });
let failure: unknown = null;
try {
  step('the server starts on a fresh data folder');
  await until('the server to answer', READY_WITHIN_MS, async () => ((await answers()) ? true : null));

  step('how long the setup status takes, read and rechecked');
  await timeSetup();

  step('first run: git is found, no model connection yet');
  if ((await stepState('git')) !== 'done') fail('setup.status does not find git');
  if ((await stepState('agent')) === 'done') fail('a fresh data folder already has a model connection');

  step('connect a scripted model on DuckDock\'s own runtime');
  const connection = Made.parse(await duckdock('connection.create', { name: 'Smoke model', runtime: 'duckdock', provider: 'openai-compatible', auth: 'endpoint', base_url: `http://127.0.0.1:${model.port}/v1`, models: MODEL }));
  await duckdock('connection.check', { id: connection.id });
  if ((await stepState('agent')) !== 'done') fail('setup.status does not see the connection as working');

  step('create a project from a git repository');
  git('init', '-q', '-b', 'main');
  await Bun.write(join(repo, 'README.md'), '# Smoke\n\nA project for the server smoke.\n');
  git('add', '.');
  git('commit', '-q', '-m', 'start');
  const project = Made.parse(await duckdock('project.create', { name: 'Smoke', repo_path: repo }));
  if ((await stepState('project')) !== 'done') fail('setup.status does not see the project');

  const agents = z.object({ agents: z.array(Agent) }).loose().parse(await fetch(`http://127.0.0.1:${port}/api/state`, { headers: ownKey() }).then((r) => r.json())).agents;
  const coder = agents.find((one) => one.seed === 'coder') ?? fail('no built-in Coder');
  const reader = agents.find((one) => one.read_only === 1) ?? fail('no built-in agent that only reads');

  step(noSandbox ? 'a task on the DuckDock runtime writes a file with no system sandbox and no question' : 'a task on the DuckDock runtime writes a file in the system sandbox');
  const work = Made.parse(await duckdock('task.create', { project_id: project.id, title: 'Write the smoke file', description: WORK_ASK, agent_id: coder.id, start: true }));
  console.log(`smoke: work task ended as ${await explained(work.id, finished(work.id, noQuestion(work.id)))}`);
  const report = JSON.stringify(await duckdock('task.report', { id: work.id }));
  if (!report.includes(WORK_FILE)) fail(`the report of the work task does not name ${WORK_FILE}: ${report}`);

  step(noSandbox ? 'a task that only reads runs with no system sandbox and no question' : 'a task that only reads runs in the system sandbox');
  const read = Made.parse(await duckdock('task.create', { project_id: project.id, title: 'Read the readme', description: READ_ASK, agent_id: reader.id, start: true }));
  console.log(`smoke: reading task ended as ${await explained(read.id, finished(read.id, noQuestion(read.id)))}`);
  if (!modelAsked.some((one) => one.includes(READ_ASK))) fail('the reading task never reached the model');
} catch (e) {
  failure = e;
  console.error(e);
} finally {
  step('stop');
  server.kill();
  const stopped = await Promise.race([server.exited, Bun.sleep(STOP_WITHIN_MS).then(() => null)]);
  await model.stop(true);
  if (stopped === null) console.error('smoke: the server did not stop in time');
  const log = join(home, 'logs');
  if (existsSync(log)) for (const file of new Bun.Glob('*').scanSync(log)) console.log(`--- ${file}\n${readFileSync(join(log, file), 'utf8').split('\n').slice(-40).join('\n')}`);
  for (const folder of [home, repo]) {
    try { rmSync(folder, { recursive: true, force: true }); } catch (e) { console.error(`smoke: ${folder} stays: ${e instanceof Error ? e.message : String(e)}`); }
  }
}
if (failure !== null) process.exit(1);
console.log('\nsmoke: passed');
