import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hostEnv, sh } from './shell.js';
import type { DraftCall } from '../record.js';
import type { QueueFacts } from './queue.js';

const TEST_TIMEOUT_MS = 180_000;
const PASSED = /^\(pass\) (.+?)(?: \[[\d.]+m?s\])?$/;
const FAILED = /^\(fail\) (.+?)(?: \[[\d.]+m?s\])?$/;
const HIDDEN_PREFIX = 'eval-hidden-';

export interface MadeTask extends MadeRoute { id: string; project: string; title: string; description: string; objective: string; kind: string; parent: string | null; needs: string[]; started: boolean; followUp: boolean; changesFiles: boolean | null; pages: number; skills: string[]; criteria: string[] }

export interface MadeRoute { writes: boolean; delivers: boolean; route: string }

export interface MadeProcess { name: string; command: string; task: string | null; port: number | null; state: string }
export interface Made { tasks: MadeTask[]; proposed: MadeTask[]; calls: string[]; held: { id: string; title: string; kind: string }[]; schedules: MadeRoute[]; processes?: MadeProcess[] }

export const nothingMade = (): Made => ({ tasks: [], proposed: [], calls: [], held: [], schedules: [] });

export interface ToolCall { who: 'agent' | 'lead'; tool: string; input: Record<string, unknown> }

export interface GradeContext {
  checkout: string;
  changed: string[];
  delivered: boolean;
  route: string | null;
  routeEvent: string | null;
  answer: string;
  tasksCreated: number;
  tools: Record<string, number>;
  drafts: DraftCall[];
  made: Made;
  calls: ToolCall[] | null;
  queue?: QueueFacts;
}

export interface Grade { score: number; notes: string[] }

export interface TestRun { passed: string[]; failed: string[]; ok: boolean; tail: string }

const TAIL_CHARS = 800;

const SERVER_FOLDER = 'server';

export async function runTest(checkout: string, file: string, folder = SERVER_FOLDER): Promise<TestRun> {
  const ran = await sh(['bun', 'test', file], { cwd: join(checkout, folder), env: hostEnv(), timeoutMs: TEST_TIMEOUT_MS });
  const lines = `${ran.out}\n${ran.err}`.split('\n').map((line) => line.trim());
  const passed = lines.flatMap((line) => PASSED.exec(line)?.[1] ?? []);
  const failed = lines.flatMap((line) => FAILED.exec(line)?.[1] ?? []);
  return { passed, failed, ok: ran.code === 0 && failed.length === 0 && passed.length > 0, tail: `${ran.out}\n${ran.err}`.slice(-TAIL_CHARS) };
}

export async function hiddenTest(checkout: string, name: string, source: string): Promise<TestRun> {
  const file = `test/${HIDDEN_PREFIX}${name}.test.ts`;
  writeFileSync(join(checkout, 'server', file), source);
  return runTest(checkout, file);
}

export const fileText = (checkout: string, path: string) => { const full = join(checkout, path); return existsSync(full) ? readFileSync(full, 'utf8') : ''; };

export const occurrences = (text: string, needle: string) => text.split(needle).length - 1;

const PRECISION = 1000;

export interface Tally { add: (weight: number, part: number, note: string) => void; check: (weight: number, ok: boolean, note: string) => void; grade: () => Grade }

export function tally(): Tally {
  let earned = 0;
  const notes: string[] = [];
  const add = (weight: number, part: number, note: string) => {
    const bounded = Math.max(0, Math.min(1, part));
    earned += weight * bounded;
    notes.push(`${(weight * bounded).toFixed(2)}/${weight.toFixed(2)} ${note}`);
  };
  return { add, check: (weight, ok, note) => add(weight, ok ? 1 : 0, note), grade: () => ({ score: Math.round(earned * PRECISION) / PRECISION, notes }) };
}

export const share = (run: TestRun, of: number) => (of ? run.passed.length / of : 0);
