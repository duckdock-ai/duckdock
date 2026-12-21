import { announce } from '../platform/bus.js';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { ownPorts } from '../platform/http.js';
import { holdChild, HELD_IN_OWN_GROUP, killTree } from '../platform/serverStop.js';
import { startedAt } from '../platform/processStarted.js';
import { readJson } from '../platform/stored.js';
import { childEnv, type Engine } from './engine.js';
import { runtimesDir } from './localHome.js';
import { presetsFile } from './presets.js';
import { SWEEP_EVERY_MS, sweepIdle, type Router } from './idle.js';
import { freshLoads, watchLoads, type Loading } from './loadProgress.js';
import type { ServerView } from './local.shared.js';

export const HEALTH_TIMEOUT_MS = 120_000;
export const HEALTH_STEP_MS = 500;
export const TOUCH_TIMEOUT_MS = 300_000;
export const TOUCH_TOKENS = 512;
export const RESTART_FIRST_MS = 1_000;
export const RESTART_SECOND_MS = 5_000;
export const RESTART_THIRD_MS = 15_000;
export const RESTART_LAST_MS = 60_000;
export const RESTART_BACKOFF_MS = [RESTART_FIRST_MS, RESTART_SECOND_MS, RESTART_THIRD_MS, RESTART_LAST_MS] as const;
const SECOND_MS = 1_000;
const ROUTER_TIMEOUT_MS = 5_000;
export const STOP_GRACE_MS = 15_000;
export const KEY_BYTES = 24;
const LOOPBACK = '127.0.0.1';
const START_MATCH_MS = 2_000;
const TOUCH_PROMPT = 'Reply with exactly one word: the capital of France.';
const STATUS_OK = 200;


const recordShape = z.object({ port: z.number().int(), pid: z.number().int(), started_at: z.number(), exe: z.string(), owner_pid: z.number().int(), owner_started_at: z.number() });
type ServerRecord = z.infer<typeof recordShape>;

const stateFile = () => join(runtimesDir(), 'server.json');
const keyFile = () => join(runtimesDir(), '.api_key');
const logFile = () => join(runtimesDir(), 'logs', 'llama-server.log');
const noRecord = (): string => '';
const noKey = (): string => '';

interface Live { child: ChildProcess | null; view: ServerView; stopping: boolean; generation: number; engine: Engine | null; sweep: ReturnType<typeof setInterval> | null; idleSince: Map<string, number>; loads: Map<string, Loading>; watching: AbortController | null }
const live: Live = { child: null, view: { status: 'off', port: null, base_url: null, error: '', engine: null, restarts: 0 }, stopping: false, generation: 0, engine: null, sweep: null, idleSince: new Map(), loads: new Map(), watching: null };
export const RELOAD_WATCH_MS = 3_000;
function setView(patch: Partial<ServerView>): void {
  live.view = { ...live.view, ...patch };
  announce({ type: 'local_server' });
}
const loadsChanged = (): void => announce({ type: 'local_server' });
const unanswered = (): null => null;
const unreadableAnswer = (): null => null;

export const serverView = (): ServerView => ({ ...live.view });
export const serverKey = async (): Promise<string> => (await readFile(keyFile(), 'utf8').catch(noKey)).trim();

async function ensureKey(): Promise<string> {
  const kept = await serverKey();
  if (kept) return kept;
  const key = randomBytes(KEY_BYTES).toString('base64url');
  await mkdir(runtimesDir(), { recursive: true });
  await writeFile(`${keyFile()}.next`, key, { mode: 0o600 });
  await rename(`${keyFile()}.next`, keyFile());
  return key;
}

async function readRecord(): Promise<ServerRecord | undefined> { return readJson(await readFile(stateFile(), 'utf8').catch(noRecord), recordShape); }

async function writeRecord(record: ServerRecord): Promise<void> {
  await writeFile(`${stateFile()}.next`, JSON.stringify(record), { mode: 0o600 });
  await rename(`${stateFile()}.next`, stateFile());
}

const sameStart = (pid: number, recorded: number) => { const now = startedAt(pid); return now !== null && Math.abs(now - recorded) < START_MATCH_MS; };
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

export async function stopOrphan(): Promise<'none' | 'stopped' | 'owned_elsewhere'> {
  const record = await readRecord();
  if (!record || !alive(record.pid) || !sameStart(record.pid, record.started_at)) return 'none';
  if (record.owner_pid !== process.pid && alive(record.owner_pid) && sameStart(record.owner_pid, record.owner_started_at)) return 'owned_elsewhere';
  killTree(record.pid);
  return 'stopped';
}

const reserved = () => new Set(ownPorts());

async function portFree(port: number): Promise<boolean> {
  try { const probe = Bun.listen({ hostname: LOOPBACK, port, socket: { data: () => undefined } }); probe.stop(true); return true; } catch { return false; }
}

async function choosePort(): Promise<number> {
  const previous = (await readRecord())?.port;
  if (previous && !reserved().has(previous) && (await portFree(previous))) return previous;
  for (;;) {
    const probe = Bun.listen({ hostname: LOOPBACK, port: 0, socket: { data: () => undefined } });
    const port = probe.port;
    probe.stop(true);
    if (!reserved().has(port)) return port;
  }
}

export function serverArgs(port: number): string[] {
  return ['--host', LOOPBACK, '--port', String(port), '--api-key-file', keyFile(), '--models-preset', presetsFile(), '--models-max', '1', '--models-autoload', '--metrics', '--slots', '--no-webui', '--jinja'];
}

const ended = (child: ChildProcess) => child.exitCode !== null || child.signalCode !== null;
const stoppedWhileStarting = (child: ChildProcess) => new Error(`the engine stopped while starting (${child.signalCode ?? `exit ${child.exitCode}`})`);

async function healthy(port: number, child: ChildProcess): Promise<void> {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  const exited = ended(child) ? Promise.resolve() : new Promise<void>((resolve) => child.once('exit', () => resolve()));
  const step = async (): Promise<boolean> => {
    const answer = await fetch(`http://${LOOPBACK}:${port}/health`, { signal: AbortSignal.timeout(HEALTH_STEP_MS * 2) }).catch(unanswered);
    if (answer?.status === STATUS_OK) return true;
    await Bun.sleep(HEALTH_STEP_MS);
    return false;
  };
  while (Date.now() < deadline) {
    const answered = await Promise.race([step(), exited.then(() => false)]);
    if (ended(child)) throw stoppedWhileStarting(child);
    if (answered) return;
  }
  throw new Error(`the engine did not answer within ${HEALTH_TIMEOUT_MS / SECOND_MS} s`);
}

export async function touch(port: number, model: string): Promise<{ ok: boolean; text: string }> {
  const key = await serverKey();
  const answer = await fetch(`http://${LOOPBACK}:${port}/v1/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(TOUCH_TIMEOUT_MS),
    body: JSON.stringify({ model, messages: [{ role: 'user', content: TOUCH_PROMPT }], max_tokens: TOUCH_TOKENS, temperature: 0 }),
  }).catch(unanswered);
  const body = answer?.ok ? z.object({ choices: z.array(z.object({ message: z.object({ content: z.string().nullable().optional(), reasoning_content: z.string().nullable().optional() }) })) }).safeParse(await answer.json()) : null;
  const message = body?.success ? body.data.choices[0]?.message : undefined;
  const said = message?.content?.trim() ?? '';
  const text = said || (message?.reasoning_content?.trim() ?? '');
  return { ok: text.length > 0, text };
}

function launch(engine: Engine, port: number): ChildProcess {
  const log = createWriteStream(logFile(), { flags: 'a' });
  log.write(`\n# start ${new Date().toISOString()} ${engine.binary} ${serverArgs(port).join(' ')}\n`);
  const child = spawn(engine.binary, serverArgs(port), { cwd: engine.folder, env: childEnv(process.env), stdio: ['ignore', 'pipe', 'pipe'], detached: HELD_IN_OWN_GROUP, windowsHide: true });
  child.stdout?.pipe(log);
  child.stderr?.pipe(log);
  holdChild(child);
  return child;
}

async function boot(engine: Engine): Promise<void> {
  await mkdir(join(runtimesDir(), 'logs'), { recursive: true });
  await ensureKey();
  const port = await choosePort();
  setView({ status: 'starting', port, base_url: `http://${LOOPBACK}:${port}/v1`, error: '', engine: `${engine.tag} ${engine.backend}` });
  const child = launch(engine, port);
  live.child = child;
  const pid = child.pid ?? 0;
  await writeRecord({ port, pid, started_at: startedAt(pid) ?? Date.now(), exe: engine.binary, owner_pid: process.pid, owner_started_at: startedAt(process.pid) ?? Date.now() });
  child.once('exit', () => { if (live.child === child) void restartAfterCrash(); });
  await healthy(port, child);
  setView({ status: 'running' });
  if (!live.watching) { live.watching = new AbortController(); void followLoads(live.watching.signal); }
  if (!live.sweep) live.sweep = setInterval(() => { void sweepIdle(httpRouter, live.idleSince, Date.now()).catch(sweepMissed); }, SWEEP_EVERY_MS);
}

async function restartAfterCrash(): Promise<void> {
  live.child = null;
  if (live.stopping || !live.engine) { setView({ status: 'off' }); return; }
  const generation = live.generation;
  const wait = RESTART_BACKOFF_MS[Math.min(live.view.restarts, RESTART_BACKOFF_MS.length - 1)] ?? 0;
  setView({ status: 'starting', restarts: live.view.restarts + 1 });
  await Bun.sleep(wait);
  if (live.stopping || live.generation !== generation) return;
  await boot(live.engine).catch((error: unknown) => { setView({ status: 'failed', error: error instanceof Error ? error.message : String(error) }); });
}

export async function startEngineServer(engine: Engine): Promise<ServerView> {
  if (live.child && live.view.status !== 'failed') return serverView();
  live.stopping = false;
  live.generation += 1;
  live.engine = engine;
  setView({ restarts: 0 });
  if ((await stopOrphan()) === 'owned_elsewhere') throw new Error('another DuckDock on this computer runs the engine');
  try { await boot(engine); } catch (error) {
    await stopEngineServer();
    setView({ status: 'failed', error: error instanceof Error ? error.message : String(error) });
  }
  return serverView();
}

export async function stopEngineServer(): Promise<void> {
  live.stopping = true;
  live.generation += 1;
  if (live.sweep) clearInterval(live.sweep);
  live.sweep = null;
  live.idleSince.clear();
  live.watching?.abort();
  live.watching = null;
  live.loads.clear();
  const child = live.child;
  live.child = null;
  if (child?.pid && child.exitCode === null) {
    const ended = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    child.kill('SIGTERM');
    const timer = setTimeout(() => { if (child.pid) killTree(child.pid); }, STOP_GRACE_MS);
    await ended;
    clearTimeout(timer);
    if (child.pid) killTree(child.pid);
  }
  setView({ status: 'off', error: '' });
}

async function routerGet(path: string): Promise<Response | null> {
  if (!live.view.port) return null;
  const answer = await fetch(`http://${LOOPBACK}:${live.view.port}${path}`, { headers: { authorization: `Bearer ${await serverKey()}` }, signal: AbortSignal.timeout(ROUTER_TIMEOUT_MS) }).catch(unanswered);
  return answer?.ok ? answer : null;
}

export async function routerJson(path: string): Promise<unknown> {
  return (await routerGet(path))?.json().catch(unreadableAnswer) ?? null;
}

export async function unloadModel(model: string): Promise<boolean> {
  if (!live.view.port) return false;
  const answer = await fetch(`http://${LOOPBACK}:${live.view.port}/models/unload`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await serverKey()}` }, body: JSON.stringify({ model }) }).catch(unanswered);
  return answer?.ok ?? false;
}

const statusList = z.object({ data: z.array(z.object({ id: z.string(), status: z.object({ value: z.string() }).partial().optional() })) });
const childQuery = (model: string) => `model=${encodeURIComponent(model)}&autoload=false`;
const sweepMissed = (): string[] => [];

async function routerText(path: string): Promise<string | null> {
  return (await routerGet(path))?.text().catch(unreadableText) ?? null;
}
const unreadableText = (): null => null;

export const httpRouter: Router = {
  models: async () => { const list = statusList.safeParse(await routerJson('/models')); return list.success ? Object.fromEntries(list.data.data.map((one) => [one.id, one.status?.value ?? 'unknown'])) : null; },
  slots: (model) => routerJson(`/slots?${childQuery(model)}`),
  metrics: (model) => routerText(`/metrics?${childQuery(model)}`),
  unload: unloadModel,
};

const watchEnded = (): void => undefined;
async function followLoads(signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    if (live.view.status === 'running' && live.view.port) await watchLoads(`http://${LOOPBACK}:${live.view.port}/models/sse`, await serverKey(), { snapshot: live.loads, changed: loadsChanged }, signal).catch(watchEnded);
    live.loads.clear();
    if (!signal.aborted) await Bun.sleep(RELOAD_WATCH_MS);
  }
}

export const serverLoads = (): Record<string, Loading> => freshLoads(live.loads, Date.now());
