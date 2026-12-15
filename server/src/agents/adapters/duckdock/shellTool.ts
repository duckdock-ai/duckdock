import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { HELD_IN_OWN_GROUP, holdChild } from '../../../platform/serverStop.js';
import type { Readable, Writable } from 'node:stream';
import { z } from 'zod';
import { madeNames, throughPlace, type Isolation, type RunsAt } from '../types.js';
import { declared, FILE_BYTES } from './fileTools.js';
import type { LoopTool, ToolAnswer } from './loop.js';
import { allowedProgram, program } from './programs.js';
import { confined, type Confined } from './sandbox.js';
import { reach, type Scope } from './scope.js';
import type { ProcessLog } from './shellReaper.js';

export const DEFAULT_TIMEOUT_MS = 120_000;
export const MAX_TIMEOUT_MS = 600_000;
export const MIN_WAIT_MS = 250;
export const MAX_WAIT_MS = 30_000;
export const EMPTY_POLL_MS = 5000;
export const SESSION_BUFFER_CHARS = 1_048_576;
export const MAX_SESSIONS = 16;
const MS_IN_SECOND = 1000;
const LOCAL_NAMES = 'localhost,127.0.0.1,::1';
const KEY_NAMES = /^(ANTHROPIC_|OPENAI_|CLAUDE_CODE_OAUTH_TOKEN$)/;

export interface ShellPlace { scope: Scope; env: Record<string, string>; isolation: Isolation | null; proxy: string | null; processes?: ProcessLog | undefined; localPorts?: (() => number[]) | undefined; at?: RunsAt | undefined }

export const proxyEnv = (url: string): Record<string, string> => ({ HTTP_PROXY: url, HTTPS_PROXY: url, http_proxy: url, https_proxy: url, NO_PROXY: LOCAL_NAMES, no_proxy: LOCAL_NAMES });
export function shellEnv(place: ShellPlace): Record<string, string> {
  const own = Object.fromEntries(Object.entries(place.env).filter(([name]) => !KEY_NAMES.test(name)));
  return { ...own, TMPDIR: place.scope.scratch, ...(place.proxy ? proxyEnv(place.proxy) : {}) };
}

export const portOf = (url: string | null): number[] => { const port = Number(URL.parse(url ?? '')?.port); return port > 0 ? [port] : []; };
export function commandOf(place: ShellPlace, command: string): Confined {
  if (!place.isolation) return { file: program('bash'), args: ['-c', command] };
  return confined(command, { ...place.isolation, read: [...place.isolation.read, place.scope.scratch], write: [...place.isolation.write, place.scope.scratch] }, 'local', [...portOf(place.proxy), ...(place.localPorts?.() ?? [])]);
}

interface Proc {
  child: ChildProcessByStdio<Writable, Readable, Readable>;
  unread: string;
  dropped: number;
  code: number | null;
  exited: Promise<void>;
  running: () => boolean;
  kill: () => void;
}

const inputClosedByCommand = (): void => undefined;

function started(place: ShellPlace, command: string, keep: number): Proc {
  const how = commandOf(place, command);
  const cwd = reach(place.scope, place.scope.cwd, true);
  const env = shellEnv(place);
  const run = throughPlace(place.at, { file: allowedProgram(how.file), args: how.args }, { interactive: true, env: madeNames(env), cwd });
  const child = spawn(run.file, run.args, { cwd, env, detached: HELD_IN_OWN_GROUP, stdio: ['pipe', 'pipe', 'pipe'] });
  holdChild(child);
  const proc: Proc = {
    child, unread: '', dropped: 0, code: null, exited: Promise.resolve(),
    running: () => child.exitCode === null && child.signalCode === null,
    kill: () => { if (child.pid && proc.running()) { try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); } } },
  };
  const pid = child.pid;
  if (pid) place.processes?.started(pid);
  const take = (chunk: Buffer) => {
    proc.unread += chunk.toString('utf8');
    if (proc.unread.length > keep) { proc.dropped += proc.unread.length - keep; proc.unread = proc.unread.slice(-keep); }
  };
  child.stdout.on('data', take);
  child.stderr.on('data', take);
  child.stdin.on('error', inputClosedByCommand);
  proc.exited = new Promise((resolve) => {
    child.on('error', (error) => { proc.unread += error.message; resolve(); });
    child.on('close', (code) => { proc.code = code; if (pid) place.processes?.ended(pid); resolve(); });
  });
  return proc;
}

function waited(proc: Proc, ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (ended: boolean) => { clearTimeout(timer); signal.removeEventListener('abort', stop); resolve(ended); };
    const stop = () => done(false);
    const timer = setTimeout(() => done(false), ms);
    signal.addEventListener('abort', stop, { once: true });
    void proc.exited.then(() => done(true));
  });
}

function taken(proc: Proc): string {
  const lost = proc.dropped ? `(${proc.dropped} earlier characters were not kept)\n` : '';
  const text = lost + proc.unread;
  proc.unread = '';
  proc.dropped = 0;
  return text.trimEnd();
}

function ended(proc: Proc, text: string): ToolAnswer {
  if (proc.code !== 0) return { text: `${text}\nExit code ${proc.code ?? 'none (killed)'}`, isError: true };
  return { text: text || '(no output)' };
}

const clampWait = (ms: number) => Math.min(Math.max(ms, MIN_WAIT_MS), MAX_WAIT_MS);

interface Sessions { next: number; live: Map<number, Proc> }

const bashInput = z.object({
  command: z.string().min(1).describe('The shell command to run in the working copy'),
  timeout: z.number().int().min(1).max(MAX_TIMEOUT_MS).optional().describe(`Milliseconds before the command is stopped; ${DEFAULT_TIMEOUT_MS} when left out, at most ${MAX_TIMEOUT_MS}. Not used with yield_after`),
  yield_after: z.number().int().min(0).max(MAX_WAIT_MS).optional().describe(`Milliseconds to wait before answering while the command keeps running as a session you can read, write to and stop with BashSession; for long builds, test runs and commands that ask for input. ${MIN_WAIT_MS} to ${MAX_WAIT_MS}`),
  description: z.string().optional().describe('Five to ten words on what the command does'),
});

async function foreground(place: ShellPlace, command: string, timeoutMs: number, signal: AbortSignal): Promise<ToolAnswer> {
  const proc = started(place, command, FILE_BYTES);
  proc.child.stdin.end();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; proc.kill(); }, timeoutMs);
  signal.addEventListener('abort', proc.kill, { once: true });
  await proc.exited;
  clearTimeout(timer);
  signal.removeEventListener('abort', proc.kill);
  const output = taken(proc);
  if (timedOut) return { text: `${output}\nThe command was stopped after ${timeoutMs / MS_IN_SECOND} seconds.`, isError: true };
  return ended(proc, output);
}

async function yielding(place: ShellPlace, sessions: Sessions, command: string, waitMs: number, signal: AbortSignal): Promise<ToolAnswer> {
  if (sessions.live.size >= MAX_SESSIONS) return { text: `${MAX_SESSIONS} sessions are running already; stop one with BashSession before starting another.`, isError: true };
  const proc = started(place, command, SESSION_BUFFER_CHARS);
  if (await waited(proc, clampWait(waitMs), signal)) return ended(proc, taken(proc));
  const id = sessions.next;
  sessions.next += 1;
  sessions.live.set(id, proc);
  const output = taken(proc);
  return { text: `${output ? `${output}\n` : ''}The command is still running as session ${id}. Read its output, send it input or stop it with BashSession.` };
}

function bashTool(place: ShellPlace, sessions: Sessions): LoopTool {
  return {
    name: 'Bash', parallel: false, input: bashInput, inputSchema: declared(bashInput),
    description: `Run a shell command (bash) in the working copy and get its output and exit code. Each call starts a new shell. It is stopped after ${DEFAULT_TIMEOUT_MS / MS_IN_SECOND} seconds unless timeout says otherwise. With yield_after the call answers after that many milliseconds and a command still running goes on as a session (see BashSession), with no time limit until the run ends. A server or watcher that must outlive this run belongs in start_process, not here. Long output is cut in the middle and saved whole to a file you can Read.`,
    run: async (raw, signal): Promise<ToolAnswer> => {
      const input = bashInput.parse(raw);
      if (input.yield_after !== undefined) return yielding(place, sessions, input.command, input.yield_after, signal);
      return foreground(place, input.command, input.timeout ?? DEFAULT_TIMEOUT_MS, signal);
    },
  };
}

const ACTIONS = ['read', 'write', 'stop'] as const;
const sessionInput = z.object({
  session: z.number().int().min(1).describe('The session number Bash gave'),
  action: z.enum(ACTIONS).describe('read: the output since the last read; write: send text to the command\'s input, then read; stop: end the command'),
  text: z.string().optional().describe('For write: the text to send; end it with \\n to press Enter'),
  wait: z.number().int().min(0).max(MAX_WAIT_MS).optional().describe(`Milliseconds to wait for more output before answering, ${MIN_WAIT_MS} to ${MAX_WAIT_MS}; the answer comes at once when the command ends`),
});

async function polled(sessions: Sessions, id: number, proc: Proc): Promise<ToolAnswer> {
  if (proc.running()) {
    const output = taken(proc);
    return { text: `${output ? `${output}\n` : '(no new output)\n'}Session ${id} is still running.` };
  }
  sessions.live.delete(id);
  const answer = ended(proc, taken(proc));
  return { ...answer, text: `${answer.text}\nSession ${id} has ended.` };
}

async function sessionStep(sessions: Sessions, input: z.infer<typeof sessionInput>, signal: AbortSignal): Promise<ToolAnswer> {
  const proc = sessions.live.get(input.session);
  if (!proc) return { text: `There is no running session ${input.session}.`, isError: true };
  if (input.action === 'stop') {
    proc.kill();
    await proc.exited;
    sessions.live.delete(input.session);
    return { text: `${taken(proc) || '(no new output)'}\nSession ${input.session} was stopped.` };
  }
  if (input.action === 'write' && proc.running()) proc.child.stdin.write(input.text ?? '');
  await waited(proc, clampWait(input.wait ?? (input.action === 'read' ? EMPTY_POLL_MS : MIN_WAIT_MS)), signal);
  return polled(sessions, input.session, proc);
}

function sessionTool(sessions: Sessions): LoopTool {
  return {
    name: 'BashSession', parallel: false, input: sessionInput, inputSchema: declared(sessionInput),
    description: 'Work with a command Bash left running as a session: read its new output, write to its input (answer a prompt, send a line to a REPL) or stop it. A read waits for output up to wait milliseconds. Sessions end with the run.',
    run: (raw, signal) => sessionStep(sessions, sessionInput.parse(raw), signal),
  };
}

export interface Shell { tools: LoopTool[]; close(): void }

export function shellTools(place: ShellPlace): Shell {
  const sessions: Sessions = { next: 1, live: new Map() };
  return {
    tools: [bashTool(place, sessions), sessionTool(sessions)],
    close: () => { for (const proc of sessions.live.values()) proc.kill(); sessions.live.clear(); },
  };
}
