import { spawn } from 'node:child_process';
import { existsSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { hostEnv, InfraError } from './lib/shell.js';

const EPHEMERAL_FROM = 49152;
const START_TIMEOUT_MS = 60_000;
const START_POLL_MS = 500;
const STOP_GRACE_MS = 5_000;
const LOG_TAIL_CHARS = 2_000;
const LOCAL_HEADER = 'x-duckdock-local';

export interface Instance { url: string; home: string; checkout: string; logFile: string; stop: () => Promise<void> }

export async function freePort(): Promise<number> {
  for (;;) {
    const probe = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => undefined } });
    const port = probe.port;
    probe.stop(true);
    if (port >= EPHEMERAL_FROM) return port;
  }
}

const CELL_TEST_WORKERS = '1';

export async function startInstance(checkout: string, home: string): Promise<Instance> {
  if (home.startsWith(join(process.env.HOME ?? '', '.duckdock'))) throw new InfraError('refusing to use the operator data folder');
  if (!existsSync(join(checkout, 'server', 'src', 'index.ts'))) throw new InfraError(`not a DuckDock checkout: ${checkout}`);
  if (!existsSync(join(checkout, 'node_modules'))) throw new InfraError(`run bun install in ${checkout} first`);
  const port = await freePort();
  const logFile = join(home, 'server.log');
  const log = openSync(logFile, 'a');
  const child = spawn('bun', ['src/index.ts'], {
    cwd: join(checkout, 'server'),
    env: hostEnv({ DUCKDOCK_HOME: home, DUCKDOCK_PORT: String(port), DUCKDOCK_WEB_PORT: String(await freePort()), DUCKDOCK_NO_DIALOGS: '1', DUCKDOCK_TEST_WORKERS: CELL_TEST_WORKERS }),
    stdio: ['ignore', log, log],
    detached: true,
  });
  const exited = new Promise<void>((done) => child.once('exit', () => done()));
  const url = `http://127.0.0.1:${port}`;
  const signal = (name: NodeJS.Signals) => { if (child.pid !== undefined) { try { process.kill(-child.pid, name); } catch { return; } } };
  const stop = async () => {
    signal('SIGTERM');
    const ended = await Promise.race([exited.then(() => true), Bun.sleep(STOP_GRACE_MS).then(() => false)]);
    if (!ended) signal('SIGKILL');
  };
  const instance = { url, home, checkout, logFile, stop };
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new InfraError(`server exited ${child.exitCode}: ${readFileSync(logFile, 'utf8').slice(-LOG_TAIL_CHARS)}`);
    if (await fetch(`${url}/api/session`).then((r) => r.ok, () => false)) {
      return instance;
    }
    await Bun.sleep(START_POLL_MS);
  }
  await stop();
  throw new InfraError('server did not answer in time');
}

const localKey = (instance: Instance) => { const file = join(instance.home, 'local.key'); return existsSync(file) ? readFileSync(file, 'utf8').trim() : ''; };
const answer = z.union([z.object({ output: z.unknown() }), z.object({ error: z.string() })]);

export class Refused extends Error {}

export async function command<T>(instance: Instance, name: string, input: unknown, shape: z.ZodType<T>): Promise<T> {
  const response = await fetch(`${instance.url}/api/commands/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', [LOCAL_HEADER]: localKey(instance) }, body: JSON.stringify(input) });
  const body = answer.parse(await response.json());
  if ('error' in body) throw new Refused(`${name}: ${body.error}`);
  return shape.parse(body.output);
}

export async function read<T>(instance: Instance, path: string, shape: z.ZodType<T>): Promise<T> {
  const response = await fetch(`${instance.url}${path}`, { headers: { [LOCAL_HEADER]: localKey(instance) } });
  if (!response.ok) throw new InfraError(`GET ${path}: ${response.status}`);
  return shape.parse(await response.json());
}

const taskShape = z.object({ id: z.string(), project_id: z.string(), title: z.string(), status: z.string(), pipeline_id: z.string().nullable(), stage_id: z.string().nullable(), branch: z.string().nullable(), agent_id: z.string().nullable(), kind: z.string().default('task'), waiting: z.object({ kind: z.string() }).loose().nullable().default(null) });
const pipelineShape = z.object({ id: z.string(), name: z.string() });
const connectionShape = z.object({ id: z.string(), runtime: z.string(), ok: z.union([z.number(), z.boolean()]), limited_until: z.number().nullable() });
const projectShape = z.object({ id: z.string(), base_branch: z.string(), pipeline_id: z.string().nullable(), repo_path: z.string() });
export const stateShape = z.object({ tasks: z.array(taskShape), pipelines: z.array(pipelineShape), connections: z.array(connectionShape), projects: z.array(projectShape) });
export type State = z.infer<typeof stateShape>;
export type TaskView = z.infer<typeof taskShape>;

export const state = (instance: Instance) => read(instance, '/api/state', stateShape);

const chatMessage = z.object({ id: z.number(), role: z.string(), text: z.string(), ts: z.number() });
export const chatShape = z.object({ messages: z.array(chatMessage), busy: z.boolean(), question: z.object({ id: z.string() }).loose().nullable() });
export type ChatView = z.infer<typeof chatShape>;
export const chat = (instance: Instance, projectId: string) => read(instance, `/api/projects/${projectId}/chat`, chatShape);

const draftShown = z.object({ type: z.literal('draft'), project_id: z.string(), draft: z.object({ id: z.string(), items: z.array(z.object({ command: z.string(), input: z.record(z.string(), z.unknown()) }).loose()) }).loose().nullable() });
export interface SeenDraft { id: string; project_id: string; items: { command: string; input: Record<string, unknown> }[] }
const SSE_DATA = 'data: ';

export function watchDrafts(instance: Instance): { drafts: SeenDraft[]; stop: () => void } {
  const drafts: SeenDraft[] = [];
  const halt = new AbortController();
  const take = (line: string) => {
    if (!line.startsWith(SSE_DATA)) return;
    let parsed: unknown;
    try { parsed = JSON.parse(line.slice(SSE_DATA.length)); } catch { return; }
    const shown = draftShown.safeParse(parsed);
    if (shown.success && shown.data.draft) drafts.push({ id: shown.data.draft.id, project_id: shown.data.project_id, items: shown.data.draft.items.map(({ command: name, input }) => ({ command: name, input })) });
  };
  void (async () => {
    const response = await fetch(`${instance.url}/api/stream`, { headers: { [LOCAL_HEADER]: localKey(instance) }, signal: halt.signal });
    if (!response.body) return;
    const decoder = new TextDecoder();
    let pending = '';
    for await (const chunk of response.body) {
      pending += decoder.decode(chunk, { stream: true });
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) take(line);
    }
  })().catch(() => undefined);
  return { drafts, stop: () => halt.abort() };
}
