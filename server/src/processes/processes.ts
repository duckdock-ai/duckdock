import { redacted } from '../platform/redact.js';
import { endsWithServer } from '../platform/windowsJob.js';
import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { freePort, portFree } from '../platform/net.js';
import { CommandError, define, type Actor } from '../platform/command.js';
import { machineHost } from '../settings/config.js';
import { addEvent, addProcess, endedProcesses, getProcess, getProject, liveProcesses, newId, removeProcess, setProcess, taskProcesses, type EndReason, type TaskProcess } from '../db.js';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { m } from '../platform/i18n.js';
import { commandsOf } from '../projects/namedCommands.js';
import { reachableTask } from '../people/taskAccess.js';
import { when } from '../platform/lifecycle.js';
import { birthOf, endGroup, forceEndGroup, groupAlive, isSame } from './processIdentity.js';
import { whenServerStops } from '../platform/serverStop.js';
import { ProcessOutput } from './processOutput.js';
import { listeningPort } from './listening.js';
import { MAX_COMMAND_CHARS, MAX_RUN_NAME_CHARS, SHELL } from '../platform/shell.js';
import { SECOND_MS } from '../platform/units.js';


const MAX_TASK_PROCESSES = 4;
const MAX_PROCESSES = 16;
const KEPT_OUTPUT_BYTES = 262_144;
const ANSWER_BYTES = 16_000;
const LOG_TAIL_LINES = 200;
const MAX_LOG_LINES = 2000;
const LAST_WORDS_CHARS = 600;
const MAX_WAIT_MS = 30_000;
const WAIT_STEP_MS = 250;
const WATCH_MS = 2000;
const SERVER_STOP_GRACE_MS = 2000;
const SERVER_STOP_POLL_MS = 100;
const FORCED_END_MS = 500;
const SETTLE_MS = 3000;
const KEEP_ENDED_MS = 604_800_000;
const MAX_ENDED_PER_TASK = 20;
const MAX_TIMEOUT_SECONDS = 86_400;
const MAX_QUIET_SECONDS = 3600;
const AFTER_LIMIT = 'DuckDock ended it on its limit, but what it had already done stays done: check the resulting state before you start it again, and raise the limit only when starting again is safe.';
const PORT_VARIABLE = 'PORT';
const DIR = join(DUCKDOCK_HOME, 'logs', 'processes');
const logOf = (id: string) => join(DIR, `${id}.log`);

interface Exit { code: number | null; signal: string | null }
interface Live { output: ProcessOutput; offered?: number; exit?: Exit }
const live = new Map<string, Live>();
const admitted = new Set<string>();

const outputOf = (id: string) => live.get(id)?.output ?? new ProcessOutput(logOf(id), KEPT_OUTPUT_BYTES);

function admit(owner: string): void {
  const running = liveProcesses();
  const ofTask = running.filter((p) => (p.task_id ?? p.project_id) === owner).length + [...admitted].filter((t) => t === owner).length;
  if (ofTask >= MAX_TASK_PROCESSES) throw new CommandError('conflict', m().processesFull(MAX_TASK_PROCESSES));
  if (running.length + admitted.size >= MAX_PROCESSES) throw new CommandError('conflict', m().processesFullAll(MAX_PROCESSES));
  admitted.add(owner);
}

export interface Launched { file: string; args: string[]; env: NodeJS.ProcessEnv; close(): void }
export type Launch = (command: string, port: number, output: string) => Promise<Launched>;
const fromPerson: Launch = async (command) => ({ file: SHELL, args: ['-c', command], env: process.env, close: () => undefined });

interface Asked { projectId: string; taskId: string | null; name: string; command: string; cwd: string; timeoutMs: number | null; quietMs: number | null; ownPort?: number }
export interface Started { process: TaskProcess; offered: number }
const portFor = async (own: number | undefined) => (own && await portFree(own) ? own : freePort());
export async function startProcess(p: Asked, launch: Launch = fromPerson): Promise<Started> {
  const owner = p.taskId ?? p.projectId;
  admit(owner);
  try {
    mkdirSync(DIR, { recursive: true });
    const id = newId();
    const port = await portFor(p.ownPort);
    const launched = await launch(p.command, port, logOf(id));
    const out = openSync(logOf(id), 'a');
    const child = spawn(launched.file, launched.args, { cwd: p.cwd, detached: true, stdio: ['ignore', out, out], env: { ...launched.env, [PORT_VARIABLE]: String(port) } });
    closeSync(out);
    endsWithServer(child.pid);
    child.on('exit', () => launched.close());
    const birth = child.pid ? birthOf(child.pid) : null;
    if (!child.pid || !birth) { launched.close(); throw new CommandError('invalid', m().processNotStarted(p.command)); }
    addProcess({ id, project_id: p.projectId, task_id: p.taskId, name: p.name, command: p.command, cwd: p.cwd, port: null, pid: child.pid, pgid: child.pid, birth, timeout_ms: p.timeoutMs, quiet_ms: p.quietMs, started: Date.now() });
    const held: Live = { output: new ProcessOutput(logOf(id), KEPT_OUTPUT_BYTES), offered: port };
    live.set(id, held);
    const ended = new Promise<void>((resolve) => { child.on('exit', (code, signal) => { held.exit = { code, signal }; look(id); resolve(); }); });
    child.unref();
    return { process: await settled(id, ended), offered: port };
  } finally { admitted.delete(owner); }
}

async function heard(id: string): Promise<TaskProcess | undefined> {
  const p = getProcess(id);
  const offered = live.get(id)?.offered;
  if (!p || p.state !== 'running' || p.port || !p.pgid) return p;
  const port = await listeningPort(p.pgid, offered);
  if (port) setProcess(id, { port });
  return getProcess(id);
}
async function settled(id: string, ended: Promise<void>): Promise<TaskProcess> {
  const until = Date.now() + SETTLE_MS;
  let over = false;
  void ended.then(() => { over = true; });
  for (;;) {
    const p = over ? getProcess(id) : await heard(id);
    if (!p) throw new CommandError('not_found', m().processMissing);
    if (p.state === 'ended' || p.port || Date.now() >= until) return p;
    await Promise.race([ended, Bun.sleep(WAIT_STEP_MS)]);
  }
}

function settle(p: TaskProcess, exit: Exit | undefined): void {
  const byItself = p.state === 'running' || p.reason === 'timeout' || p.reason === 'quiet';
  const reason: EndReason = p.state === 'stopping' ? p.reason ?? 'stopped' : !exit ? 'lost' : exit.signal ? 'signal' : 'exit';
  setProcess(p.id, { state: 'ended', reason, exit_code: exit?.code ?? null, exit_signal: exit?.signal ?? null, ended: Date.now() });
  outputOf(p.id).trim();
  live.delete(p.id);
  if (byItself && p.task_id) addEvent(p.task_id, 'system', 'dock', m().processEnded(p.name, { reason, code: exit?.code ?? null, signal: exit?.signal ?? null }, outputOf(p.id).tail(LAST_WORDS_CHARS).trim()));
}
function passed(p: TaskProcess): EndReason | null {
  const now = Date.now();
  if (p.timeout_ms && now - p.started >= p.timeout_ms) return 'timeout';
  if (p.quiet_ms && now - (outputOf(p.id).lastPrinted() ?? p.started) >= p.quiet_ms) return 'quiet';
  return null;
}
function look(id: string): void {
  const p = getProcess(id);
  if (!p || p.state === 'ended') return;
  if (!p.pgid || !groupAlive(p.pgid)) { settle(p, live.get(id)?.exit); return; }
  const limit = p.state === 'running' ? passed(p) : null;
  if (limit) stopProcess(id, limit);
}

export function stopProcess(id: string, why: EndReason = 'stopped'): void {
  const p = getProcess(id);
  if (!p || p.state !== 'running') return;
  setProcess(id, { state: 'stopping', reason: why });
  if (!p.pgid || !endGroup(p.pgid)) look(id);
}
when('runOver', ({ taskId }) => { for (const p of taskProcesses(taskId)) if (p.state === 'running') stopProcess(p.id, 'task-over'); });

const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
async function groupsEnded(groups: number[], ms: number): Promise<number[]> {
  const until = Date.now() + ms;
  let left = groups.filter(groupAlive);
  while (left.length && Date.now() < until) { await pause(SERVER_STOP_POLL_MS); left = left.filter(groupAlive); }
  return left;
}
export async function endAllProcesses(): Promise<void> {
  const running = liveProcesses().filter((p) => p.state !== 'ended');
  for (const p of running) stopProcess(p.id);
  const left = await groupsEnded(running.flatMap((p) => (p.pgid ? [p.pgid] : [])), SERVER_STOP_GRACE_MS);
  for (const pgid of left) forceEndGroup(pgid);
  await groupsEnded(left, FORCED_END_MS);
  for (const p of running) look(p.id);
}

function retire(): void {
  const perTask = new Map<string | null, number>();
  for (const p of endedProcesses()) {
    const nth = (perTask.get(p.task_id) ?? 0) + 1;
    perTask.set(p.task_id, nth);
    if (nth <= MAX_ENDED_PER_TASK && Date.now() - (p.ended ?? 0) < KEEP_ENDED_MS) continue;
    removeProcess(p.id);
    rmSync(logOf(p.id), { force: true });
  }
}
export function resumeProcesses(): void {
  whenServerStops(endAllProcesses);
  for (const p of liveProcesses()) {
    if (p.pid && p.birth && isSame(p.pid, p.birth)) live.set(p.id, { output: new ProcessOutput(logOf(p.id), KEPT_OUTPUT_BYTES) });
    else setProcess(p.id, { state: 'ended', reason: 'lost', ended: Date.now() });
  }
  setInterval(() => {
    for (const p of liveProcesses()) { live.get(p.id)?.output.trim(); look(p.id); void heard(p.id); }
    retire();
  }, WATCH_MS).unref();
}

function news(id: string, waitMs: number): Promise<void> {
  const until = Date.now() + waitMs;
  return new Promise((resolve) => {
    const step = setInterval(() => {
      look(id);
      const held = live.get(id);
      if (held && !held.output.hasUnread() && Date.now() < until) return;
      clearInterval(step);
      resolve();
    }, WAIT_STEP_MS);
  });
}

export const shownProcess = (p: TaskProcess) => ({ ...p, url: p.port ? `http://${machineHost()}:${p.port}` : '' });
const runningFor = (p: TaskProcess) => (p.state === 'running' ? { running_seconds: Math.floor((Date.now() - p.started) / SECOND_MS) } : {});
function nextStep(p: TaskProcess): string {
  if (p.state === 'running') return 'Still running. To wait for new output or for its end, poll again with wait_ms instead of polling in a loop.';
  if (p.state === 'stopping') return 'Asked to stop, not gone yet. Poll again to confirm before you say it is stopped.';
  const how = `Over (${p.reason ?? 'exit'}${p.exit_code === null ? '' : `, exit code ${p.exit_code}`}${p.exit_signal ? `, signal ${p.exit_signal}${p.reason === 'signal' ? ' that DuckDock did not send' : ''}` : ''}).`;
  return p.reason === 'timeout' || p.reason === 'quiet' ? `${how} ${AFTER_LIMIT}` : `${how} Read the rest with process_log if you need it; start_process starts a new one.`;
}
const NOT_LISTENING = (offered: number) => `Running, but not listening on any port yet. It was offered port ${offered} in PORT; a command that ignores PORT listens elsewhere, and port then shows the one it really listens on. Name no address until port is set: poll again with wait_ms.`;
const LISTENING = (port: number, offered: number) => (port === offered ? `Running and listening on port ${port}.` : `Running and listening on port ${port}, not on port ${offered} it was offered in PORT.`);
function startedNext(p: TaskProcess, offered: number): string {
  if (p.state !== 'running') return nextStep(p);
  return p.port ? LISTENING(p.port, offered) : NOT_LISTENING(offered);
}
function startedAnswer({ process: p, offered }: Started) {
  const over = p.state === 'ended' ? { output: redacted(outputOf(p.id).tail(LAST_WORDS_CHARS)) } : {};
  return { ...shownProcess(p), offered_port: offered, ...over, next: startedNext(p, offered) };
}
function reach(id: string, actor: Actor): TaskProcess {
  const p = getProcess(id);
  if (!p || (actor.kind === 'agent' && actor.taskId !== p.task_id)) throw new CommandError('not_found', m().processMissing);
  return p;
}

const startInput = z.object({
  task_id: z.string(), name: z.string().trim().min(1).max(MAX_RUN_NAME_CHARS), command: z.string().trim().min(1).max(MAX_COMMAND_CHARS),
  timeout_seconds: z.number().int().min(1).max(MAX_TIMEOUT_SECONDS).optional().describe('End it after this long, however it is doing'),
  quiet_seconds: z.number().int().min(1).max(MAX_QUIET_SECONDS).optional().describe('End it when it has printed nothing for this long'),
});
export async function startTaskProcess(input: z.infer<typeof startInput>, actor: Actor, launch: Launch, ownPort?: number): Promise<ReturnType<typeof startedAnswer>> {
  const { task_id, name, command, timeout_seconds, quiet_seconds } = input;
  const task = reachableTask(task_id, actor);
  if (!task.worktree) throw new CommandError('invalid', m().noWorktree);
  return startedAnswer(await startProcess({ projectId: task.project_id, taskId: task.id, name, command, cwd: task.worktree, timeoutMs: timeout_seconds ? timeout_seconds * SECOND_MS : null, quietMs: quiet_seconds ? quiet_seconds * SECOND_MS : null, ...(ownPort ? { ownPort } : {}) }, launch));
}
export const processStart = define({
  name: 'process.start',
  effect: 'write',
  lead: 'never',
  description: 'Start a long-running command for a task in its working copy, such as a dev server. DuckDock gives it a free port in the PORT variable, keeps its output and ends it when the task is over. A server has no limits; give timeout_seconds to a command that must finish, and quiet_seconds to one that is stuck when it prints nothing. It answers after it settles, within a few seconds: whether it ended already (with its exit code and last output) or still runs, and port, the port it really listens on, empty while it listens on none. Report only what the answer shows; read its output with process_poll.',
  input: startInput,
  run: async (input, actor) => {
    if (actor.kind === 'agent') throw new CommandError('forbidden', m().processOnlyFromRun);
    return startTaskProcess(input, actor, fromPerson);
  },
});
export const processRun = define({
  name: 'process.run',
  effect: 'write',
  description: 'Start a named command of a project in the project folder, such as its dev server. The names come from the project setting commands (project.update). It keeps running until it is stopped with process.stop; its output is read with process.log. A command that is already running is not started twice. It answers after it settles, within a few seconds: whether it ended already (with its exit code and last output) or still runs, and port, the port it really listens on, empty while it listens on none. Report only what the answer shows.',
  input: z.object({ project_id: z.string(), name: z.string().trim().min(1) }),
  run: async ({ project_id, name }, actor) => {
    if (actor.kind === 'agent') throw new CommandError('forbidden', m().processNotForTask);
    const project = getProject(project_id);
    const named = project && commandsOf(project).find((c) => c.name === name);
    if (!project || !named) throw new CommandError('not_found', m().commandMissing(name));
    if (liveProcesses().some((p) => p.project_id === project.id && !p.task_id && p.name === name)) throw new CommandError('conflict', m().commandRunning(name));
    return startedAnswer(await startProcess({ projectId: project.id, taskId: null, name, command: named.command, cwd: project.repo_path, timeoutMs: null, quietMs: null }));
  },
});
export const processList = define({
  name: 'process.list',
  effect: 'read',
  description: 'The processes DuckDock started for a task, running and finished, with state, port and address.',
  input: z.object({ task_id: z.string() }),
  run: ({ task_id }, actor) => taskProcesses(reachableTask(task_id, actor).id).map(shownProcess),
});
const redactedRead = (read: { output: string; missed: boolean }) => ({ ...read, output: redacted(read.output) });
export const processPoll = define({
  name: 'process.poll',
  effect: 'read',
  description: 'The state of a process and what it printed. The task\'s own agent gets what is new since it last asked, and `missed` says some output was dropped before it was read; anyone else gets the end of the output. With wait_ms the answer waits that long for new output or for the end of the process. While it runs, running_seconds says how long it has run, and port the port it really listens on, empty while it listens on none.',
  input: z.object({ id: z.string(), wait_ms: z.number().int().min(0).max(MAX_WAIT_MS).default(0) }),
  run: async ({ id, wait_ms }, actor) => {
    const mine = actor.kind === 'agent';
    if (wait_ms > 0 && reach(id, actor).state !== 'ended') await news(id, wait_ms);
    look(reach(id, actor).id);
    await heard(id);
    const p = reach(id, actor);
    const read = mine ? redactedRead(outputOf(id).unread(ANSWER_BYTES)) : { output: redacted(outputOf(id).tail(ANSWER_BYTES)), missed: false };
    return { ...shownProcess(p), ...read, ...runningFor(p), next: nextStep(p) };
  },
});
export const processLog = define({
  name: 'process.log',
  effect: 'read',
  description: `What a process printed, by lines: the last ${LOG_TAIL_LINES} unless told otherwise; offset and limit page through what is kept. Reading the log does not move what process_poll counts as new.`,
  input: z.object({ id: z.string(), offset: z.number().int().min(0).optional(), limit: z.number().int().min(1).max(MAX_LOG_LINES).default(LOG_TAIL_LINES) }),
  run: ({ id, offset, limit }, actor) => {
    const p = reach(id, actor);
    const output = outputOf(id);
    const shown = output.lines(limit, offset);
    return { id: p.id, state: p.state, ...shown, text: redacted(shown.text), truncated: output.truncated };
  },
});
export const processStop = define({
  name: 'process.stop',
  effect: 'write',
  description: 'Ask a process DuckDock started to stop, with everything it started itself. The answer says it was asked; it is stopped once process_poll shows it over.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => {
    stopProcess(reach(id, actor).id);
    const p = reach(id, actor);
    return { ...shownProcess(p), next: nextStep(p) };
  },
});
export const processRemove = define({
  name: 'process.remove',
  effect: 'destructive',
  description: 'Forget a finished process: its record and its output. A process that is not over is refused; stop it first.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => {
    const p = reach(id, actor);
    if (p.state !== 'ended') throw new CommandError('conflict', m().processNotOver);
    removeProcess(p.id);
    rmSync(logOf(p.id), { force: true });
    return { ok: true };
  },
});
