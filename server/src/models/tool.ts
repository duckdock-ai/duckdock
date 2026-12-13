import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { runProgram } from '../platform/shell.js';
import { readGraph, readTlc, type StateGraph, type Verdict } from './tlcOutput.js';

export const CHECKER = {
  name: 'TLC',
  version: '1.7.4',
  url: 'https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar',
  sha256: '936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88',
} as const;
export const MIN_JAVA = 11;
const OLD_SCHEME = 1;
const VERSION_TIMEOUT_MS = 10_000;
const OUTPUT_TAIL = 2_000_000;
const GRAPH = 'graph';
const REWRITTEN = 'rewritten.cfg';

export const checkerPath = () => join(DUCKDOCK_HOME, 'tools', 'tla2tools.jar');

export type Lack = 'java' | 'newerJava' | 'checker';
export type Tool =
  | { ready: true; java: string; javaVersion: number; jar: string }
  | { ready: false; lacks: Lack[]; javaVersion: number | null };

export function javaMajor(said: string): number | null {
  const found = /version "(\d+)(?:\.(\d+))?/.exec(said);
  if (!found) return null;
  const first = Number(found[1]);
  return first === OLD_SCHEME ? Number(found[2] ?? first) : first;
}

const JVM_FOLDERS = ['/usr/lib/jvm', '/Library/Java/JavaVirtualMachines'];
const KEG_JAVA = ['/opt/homebrew/opt/openjdk/bin/java', '/usr/local/opt/openjdk/bin/java'];
const inFolder = (folder: string): string[] => (existsSync(folder) ? readdirSync(folder).flatMap((name) => [join(folder, name, 'bin', 'java'), join(folder, name, 'Contents', 'Home', 'bin', 'java')]) : []);
function javaPlaces(): string[] {
  const home = process.env.JAVA_HOME;
  return [...(home ? [join(home, 'bin', 'java')] : []), 'java', ...[...KEG_JAVA, ...JVM_FOLDERS.flatMap(inFolder)].filter((path) => existsSync(path))];
}

async function javaFound(): Promise<{ path: string; version: number } | null> {
  let best: { path: string; version: number } | null = null;
  for (const path of javaPlaces()) {
    const told = await runProgram(path, ['-version'], { cwd: tmpdir(), timeoutMs: VERSION_TIMEOUT_MS, tail: OUTPUT_TAIL });
    const version = told.ok ? javaMajor(told.output) : null;
    if (version && version >= MIN_JAVA) return { path, version };
    if (version && (!best || version > best.version)) best = { path, version };
  }
  return best;
}

export async function modelTool(): Promise<Tool> {
  const java = await javaFound();
  const jar = checkerPath();
  const lacks: Lack[] = [...(!java ? ['java' as const] : java.version < MIN_JAVA ? ['newerJava' as const] : []), ...(existsSync(jar) ? [] : ['checker' as const])];
  if (!java || lacks.length) return { ready: false, lacks, javaVersion: java?.version ?? null };
  return { ready: true, java: java.path, javaVersion: java.version, jar };
}

export class WrongDownload extends Error {}
export async function installChecker(): Promise<string> {
  const reply = await fetch(CHECKER.url);
  if (!reply.ok) throw new WrongDownload(String(reply.status));
  const bytes = Buffer.from(await reply.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== CHECKER.sha256) throw new WrongDownload('sha256');
  const path = checkerPath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
  return path;
}

export interface Checked { verdict: Verdict; graph: StateGraph | null; command: string }
export async function runChecker(tool: Extract<Tool, { ready: true }>, at: { dir: string; spec: string; config: string; configText?: string }, timeoutMs: number): Promise<Checked> {
  const scratch = mkdtempSync(join(tmpdir(), 'duckdock-model-'));
  try {
    const config = at.configText === undefined ? at.config : join(scratch, REWRITTEN);
    if (at.configText !== undefined) writeFileSync(config, at.configText);
    const told = await runProgram(tool.java, [
      '-XX:+UseParallelGC', '-cp', tool.jar, 'tlc2.TLC', '-tool', '-workers', '1', '-metadir', join(scratch, 'states'),
      '-config', config, '-dump', 'dot,actionlabels', join(scratch, GRAPH), at.spec,
    ], { cwd: at.dir, timeoutMs, tail: OUTPUT_TAIL });
    const verdict = readTlc(told.output);
    const dot = join(scratch, `${GRAPH}.dot`);
    return { verdict, graph: verdict.kind === 'passed' && existsSync(dot) ? readGraph(readFileSync(dot, 'utf8')) : null, command: `${CHECKER.name} ${at.spec} (${at.config})` };
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}
