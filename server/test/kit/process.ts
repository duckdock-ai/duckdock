import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import type { Subprocess, SpawnOptions } from 'bun';
import { scratch } from './temp.js';

const EXECUTABLE = 0o755;
const LEAVE_GRACE_MS = 2000;
const GRACE_STEP_MS = 50;
const ZOMBIE = 'Z';

export interface Live { pid: number; command: string }
interface Started { child: Subprocess; command: string; inTest: boolean }

const started = new Set<Started>();
let testRunning = false;

export type Scope = 'test' | 'file';
export const markTest = (running: boolean): void => { testRunning = running; };
export const currentScope = (): Scope => (testRunning ? 'test' : 'file');

export function startProcess<const In extends SpawnOptions.Writable = 'ignore', const Out extends SpawnOptions.Readable = 'pipe', const Err extends SpawnOptions.Readable = 'inherit'>(command: string[], options?: SpawnOptions.SpawnOptions<In, Out, Err>, scope = currentScope()): Subprocess<In, Out, Err> {
  const child = Bun.spawn<In, Out, Err>(command, options);
  const one: Started = { child, command: command.join(' '), inTest: scope === 'test' };
  started.add(one);
  void child.exited.then(() => { started.delete(one); });
  return child;
}

export async function eachLine(stream: ReadableStream<Uint8Array>, take: (line: string) => void): Promise<void> {
  const decoder = new TextDecoder();
  let rest = '';
  for await (const chunk of stream) {
    const lines = `${rest}${decoder.decode(chunk, { stream: true })}`.split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) if (line.trim()) take(line);
  }
  if (rest.trim()) take(rest);
}

export interface RunOptions { cwd?: string; env?: Record<string, string | undefined> }

export interface Ran { status: number | null; stdout: string; stderr: string }

export function runProgram(command: string[], options: RunOptions = {}): Ran {
  const ran = Bun.spawnSync(command, { cwd: options.cwd ?? process.cwd(), env: options.env ?? process.env, stdout: 'pipe', stderr: 'pipe' });
  return { status: ran.exitCode, stdout: ran.stdout.toString(), stderr: ran.stderr.toString() };
}

export async function stopProcess(child: Subprocess): Promise<void> {
  child.kill('SIGTERM');
  await child.exited;
}

function stillRunning(inTest: boolean): Started[] {
  return [...started].filter((one) => one.inTest === inTest && one.child.exitCode === null && one.child.signalCode === null);
}

export function endStarted(inTest: boolean): string[] {
  const left = stillRunning(inTest);
  for (const one of left) { one.child.kill('SIGKILL'); started.delete(one); }
  return left.map((one) => one.command);
}

function processTable(): { pid: number; ppid: number; state: string; command: string }[] {
  const ran = Bun.spawnSync(['ps', '-A', '-o', 'pid=,ppid=,stat=,command='], { stdout: 'pipe', stderr: 'ignore' });
  return ran.stdout.toString().split('\n').map((line) => /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line)).filter((m) => m !== null)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), state: m[3] ?? '', command: m[4] ?? '' }))
    .filter((row) => row.pid !== ran.pid);
}

const own = new Set<number>();
export const keepOwn = (pid: number): void => { own.add(pid); };

export function liveDescendants(root = process.pid): Live[] {
  const table = processTable().filter((row) => !own.has(row.pid));
  const found: Live[] = [];
  const parents = [root];
  for (let parent = parents.shift(); parent !== undefined; parent = parents.shift()) {
    for (const row of table.filter((one) => one.ppid === parent)) {
      parents.push(row.pid);
      if (!row.state.startsWith(ZOMBIE)) found.push({ pid: row.pid, command: row.command });
    }
  }
  return found;
}

const GONE = 'ESRCH';
function killIfThere(pid: number): void {
  try { process.kill(pid, 'SIGKILL'); } catch (e) { if (!(e instanceof Error && 'code' in e && e.code === GONE)) throw e; }
}

export async function endDescendants(): Promise<Live[]> {
  const deadline = Date.now() + LEAVE_GRACE_MS;
  let left = liveDescendants();
  while (left.length && Date.now() < deadline) {
    await Bun.sleep(GRACE_STEP_MS);
    left = liveDescendants();
  }
  for (const one of left) killIfThere(one.pid);
  return left;
}

export interface Programs { bin: string; path: string }

export function fakePrograms(programs: Record<string, string>): Programs {
  const bin = scratch('bin');
  mkdirSync(bin, { recursive: true });
  for (const [name, script] of Object.entries(programs)) {
    writeFileSync(join(bin, name), script);
    chmodSync(join(bin, name), EXECUTABLE);
  }
  return { bin, path: `${bin}${delimiter}${process.env.PATH ?? ''}` };
}

export const FAKE_ENGINE = join(import.meta.dir, 'fakeEngine.ts');
export const LISTENER = join(import.meta.dir, 'listener.ts');
export const listenerCommand = (port: string): string => `"${process.execPath}" "${LISTENER}" ${port}`;
export const fakeEngineProgram = (mode: string, pids: string): string => `#!/bin/sh\nexec "${process.execPath}" "${FAKE_ENGINE}" ${mode} "${pids}" "$@"\n`;

const SERVER = join(import.meta.dir, '..', '..');
const FIXTURE_FILES = join('test', 'kit', 'fixtures', 'files');

export async function runFixtureFile(name: string, env: Record<string, string> = {}): Promise<{ code: number; output: string }> {
  const child = startProcess([process.execPath, 'test', `./${join(FIXTURE_FILES, name)}`], { cwd: SERVER, env: { ...process.env, ...env }, stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { code, output: `${out}${err}` };
}
