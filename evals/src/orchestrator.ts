import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { BatteryTask } from './battery/types.js';
import { flag, option } from './lib/args.js';
import { readRecord, recordShape, SKIPPED_FILE, zeroSpend } from './record.js';
import { BATTERY_RUNTIMES, RUNTIMES, runtimeShape, type Runtime } from './runtimes.js';
import { hostEnv, sh } from './lib/shell.js';
import { loadSuite, taskIn } from './suite.js';

const EXIT_INFRA = 3;
const EXIT_SKIPPED = 4;
const EVAL_ENV = /^EVAL_/;
const INFRA_FUSE = 3;
const WORKER_GRACE_MS = 600_000;
const DEFAULT_PARALLEL = 2;
const DEFAULT_REPS = 2;
const ERROR_TAIL_CHARS = 600;
const MS_PER_S = 1000;
const WORKER = join(import.meta.dirname, 'worker.ts');

interface Arm { name: string; checkout: string; seed: string | null; mode: string }
interface Plan { arms: Arm[]; runtimes: Runtime[]; suite: BatteryTask[]; tasks: string[]; reps: number; parallel: number; out: string; model: string; scripted: boolean }
interface Cell { arm: Arm; runtime: Runtime; task: string; rep: number; out: string }
const USAGE = 'usage: bun evals/src/orchestrator.ts --arms=name=/checkout[,name=/checkout] --out=evals/results/<dir> [--runtimes=duckdock,claude-code,codex] [--model=haiku] [--suite=<module>] [--scripted] [--seed=name=/seed.json] [--mode=name=read|ask|auto] [--base-url=<openai-compatible server>] [--tasks=id,id] [--reps=2] [--parallel=2]';

function seedOf(arm: string): string | null {
  const pair = (option('seed') ?? '').split(',').find((one) => one.startsWith(`${arm}=`));
  return pair ? resolve(pair.slice(arm.length + 1)) : null;
}

function modeOf(arm: string): string {
  const pair = (option('mode') ?? '').split(',').find((one) => one.startsWith(`${arm}=`));
  return pair ? pair.slice(arm.length + 1) : '';
}

function runtimesOf(): Runtime[] {
  const asked = (option('runtimes') ?? BATTERY_RUNTIMES.join(',')).split(',').filter(Boolean).map((one) => runtimeShape.safeParse(one));
  if (asked.some((one) => !one.success)) { console.error(`runtimes are ${RUNTIMES.join(', ')}`); process.exit(2); }
  return asked.flatMap((one) => (one.success ? [one.data] : []));
}

async function plan(): Promise<Plan> {
  const arms = (option('arms') ?? '').split(',').filter(Boolean).map((pair) => {
    const [name = '', checkout = ''] = pair.split('=');
    return { name, checkout: resolve(checkout), seed: seedOf(name), mode: modeOf(name) };
  });
  const out = option('out');
  if (!arms.length || arms.some((arm) => !arm.name || !existsSync(arm.checkout) || (arm.seed !== null && !existsSync(arm.seed))) || !out) {
    console.error(USAGE);
    process.exit(2);
  }
  const suite = await loadSuite(option('suite'));
  const tasks = (option('tasks') ?? suite.map((task) => task.id).join(',')).split(',').filter(Boolean);
  const unknown = tasks.filter((id) => !taskIn(suite, id));
  if (unknown.length) { console.error(`unknown tasks: ${unknown.join(', ')}`); process.exit(2); }
  return { arms, runtimes: runtimesOf(), suite, tasks, reps: Number(option('reps') ?? DEFAULT_REPS), parallel: Number(option('parallel') ?? DEFAULT_PARALLEL), out: resolve(out), model: option('model') ?? '', scripted: flag('scripted') };
}

function pending(p: Plan): Cell[] {
  const reps = Array.from({ length: p.reps }, (_, at) => at + 1);
  const all = p.tasks.flatMap((task) => p.runtimes.flatMap((runtime) => p.arms.flatMap((arm) => reps.map((rep): Cell => ({ arm, runtime, task, rep, out: join(p.out, `${arm.name}__${runtime}__${task}__rep${rep}.json`) })))));
  return all.filter((cell) => {
    const kept = readRecord(cell.out);
    return !(kept && (kept.error === null || kept.error.startsWith('retried:')));
  });
}

function errorRecord(p: Plan, cell: Cell, error: string, wallS: number) {
  return recordShape.parse({
    arm: cell.arm.name, runtime: cell.runtime, model: p.model, checkout: cell.arm.checkout, commit: 'unknown', task: cell.task, rep: cell.rep, score: 0, notes: [], error, outcome: 'infra',
    wall_s: wallS, weighted: 0, run_runtimes: {}, turns: 0, tool_calls_total: 0, tool_counts: {}, lead_tool_counts: {}, spend: { total: zeroSpend(), by_kind: {} },
    route: null, route_event: null, steps: [], verdicts: [], returns: 0, approvals: 0, user_roundtrips: 0, manual_starts: 0, tasks_created: 0, delivered: false, changed_files: [], answer: '',
  });
}

type Status = 'ok' | 'infra' | 'worker_error' | 'skipped';

const evalEnv = () => Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && EVAL_ENV.test(entry[0])));

function workerArgs(p: Plan, cell: Cell): string[] {
  const given = { arm: cell.arm.name, checkout: cell.arm.checkout, runtime: cell.runtime, task: cell.task, rep: String(cell.rep), out: cell.out, suite: option('suite') ?? '', model: p.model, seed: cell.arm.seed ?? '', mode: cell.arm.mode, 'base-url': option('base-url') ?? '' };
  return [...Object.entries(given).filter(([, value]) => value !== '').map(([name, value]) => `--${name}=${value}`), ...(p.scripted ? ['--scripted'] : [])];
}

async function runCell(p: Plan, cell: Cell, attempt: number, skipped: Map<string, string>): Promise<Status> {
  const task = taskIn(p.suite, cell.task);
  const started = Date.now();
  const ran = await sh(['bun', WORKER, ...workerArgs(p, cell)], { cwd: process.cwd(), env: hostEnv(evalEnv()), timeoutMs: (task?.timeoutMs ?? 0) + WORKER_GRACE_MS });
  const wall = (Date.now() - started) / MS_PER_S;
  const name = `${cell.arm.name}/${cell.runtime}/${cell.task}/rep${cell.rep}`;
  writeFileSync(`${cell.out}.log`, `exit ${ran.code}\n--- stdout\n${ran.out}\n--- stderr\n${ran.err}\n`);
  if (ran.code === EXIT_SKIPPED) { skipped.set(cell.runtime, ran.out.trim()); console.log(`  skipped ${cell.runtime}: ${ran.out.trim()}`); return 'skipped'; }
  if (ran.code === 0 && existsSync(cell.out)) { console.log(`  ${name}: ${ran.out.trim().split('\n').pop() ?? ''}`); return 'ok'; }
  const reason = `${ran.code === EXIT_INFRA ? 'infra' : `worker exit ${ran.code}`}: ${ran.err.slice(-ERROR_TAIL_CHARS)}`;
  rmSync(cell.out, { force: true });
  writeFileSync(cell.out, JSON.stringify(errorRecord(p, cell, attempt > 0 ? `retried: ${reason}` : reason, wall), null, 1));
  console.log(`  ${name}: ${reason.split('\n')[0] ?? ''}`);
  return ran.code === EXIT_INFRA ? 'infra' : 'worker_error';
}

async function main() {
  const p = await plan();
  mkdirSync(p.out, { recursive: true });
  const cells = pending(p);
  console.log(`cells to run: ${cells.length} (parallel ${p.parallel})`);
  const skipped = new Map<string, string>();
  let infra = 0;
  let next = 0;
  const lane = async () => {
    while (next < cells.length && infra < INFRA_FUSE) {
      const cell = cells[next++];
      if (!cell) return;
      if (skipped.has(cell.runtime)) continue;
      let status = await runCell(p, cell, 0, skipped);
      if (status === 'infra' || status === 'worker_error') status = await runCell(p, cell, 1, skipped);
      if (status === 'infra') infra += 1;
    }
  };
  await Promise.all(Array.from({ length: p.parallel }, lane));
  writeFileSync(join(p.out, SKIPPED_FILE), JSON.stringify(Object.fromEntries(skipped), null, 1));
  if (infra >= INFRA_FUSE) { console.error(`stopped: ${infra} infra aborts`); process.exit(EXIT_INFRA); }
  console.log('battery complete');
}

await main();
