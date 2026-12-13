import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { BATTERY, taskById } from './battery/index.js';
import { readRecord, recordShape } from './record.js';
import { hostEnv, sh } from './lib/shell.js';

const EXIT_INFRA = 3;
const INFRA_FUSE = 3;
const WORKER_GRACE_MS = 600_000;
const DEFAULT_PARALLEL = 2;
const DEFAULT_REPS = 2;
const ERROR_TAIL_CHARS = 600;
const MS_PER_S = 1000;
const WORKER = join(import.meta.dirname, 'worker.ts');

interface Arm { name: string; checkout: string; seed: string | null }
interface Plan { arms: Arm[]; tasks: string[]; reps: number; parallel: number; out: string }
interface Cell { arm: Arm; task: string; rep: number; out: string }

function option(name: string): string | undefined {
  const given = process.argv.slice(2).find((arg) => arg.startsWith(`--${name}=`));
  return given?.slice(name.length + `--=`.length);
}

function seedOf(arm: string): string | null {
  const pair = (option('seed') ?? '').split(',').find((one) => one.startsWith(`${arm}=`));
  return pair ? resolve(pair.slice(arm.length + 1)) : null;
}

function plan(): Plan {
  const arms = (option('arms') ?? '').split(',').filter(Boolean).map((pair) => {
    const [name = '', checkout = ''] = pair.split('=');
    return { name, checkout: resolve(checkout), seed: seedOf(name) };
  });
  const out = option('out');
  if (!arms.length || arms.some((arm) => !arm.name || !existsSync(arm.checkout) || (arm.seed !== null && !existsSync(arm.seed))) || !out) {
    console.error('usage: bun evals/src/orchestrator.ts --arms=name=/checkout[,name=/checkout] --out=evals/results/<dir> [--seed=name=/seed.json] [--tasks=id,id] [--reps=2] [--parallel=2]');
    process.exit(2);
  }
  const tasks = (option('tasks') ?? BATTERY.map((task) => task.id).join(',')).split(',').filter(Boolean);
  const unknown = tasks.filter((id) => !taskById(id));
  if (unknown.length) { console.error(`unknown tasks: ${unknown.join(', ')}`); process.exit(2); }
  return { arms, tasks, reps: Number(option('reps') ?? DEFAULT_REPS), parallel: Number(option('parallel') ?? DEFAULT_PARALLEL), out: resolve(out) };
}

function pending(p: Plan): Cell[] {
  const cells: Cell[] = [];
  for (const task of p.tasks) for (const arm of p.arms) for (let rep = 1; rep <= p.reps; rep++) {
    const out = join(p.out, `${arm.name}__${task}__rep${rep}.json`);
    const kept = readRecord(out);
    if (kept && kept.error === null) continue;
    if (kept?.error && kept.error.startsWith('retried:')) continue;
    cells.push({ arm, task, rep, out });
  }
  return cells;
}

function errorRecord(cell: Cell, error: string, wallS: number) {
  return recordShape.parse({
    arm: cell.arm.name, checkout: cell.arm.checkout, commit: 'unknown', task: cell.task, rep: cell.rep, score: 0, notes: [], error, outcome: 'infra',
    wall_s: wallS, turns: 0, tool_calls_total: 0, tool_counts: {}, lead_tool_counts: {}, spend: { total: { runs: 0, fresh_in: 0, cache_read: 0, cache_write: 0, out: 0, run_s: 0 }, by_kind: {} },
    route: null, route_event: null, steps: [], verdicts: [], returns: 0, approvals: 0, user_roundtrips: 0, manual_starts: 0, tasks_created: 0, delivered: false, changed_files: [], answer: '',
  });
}

type Status = 'ok' | 'infra' | 'worker_error';

async function runCell(cell: Cell, attempt: number): Promise<Status> {
  const task = taskById(cell.task);
  const started = Date.now();
  const ran = await sh(['bun', WORKER, cell.arm.name, cell.arm.checkout, cell.task, String(cell.rep), cell.out, ...(cell.arm.seed ? [cell.arm.seed] : [])], { cwd: process.cwd(), env: hostEnv(), timeoutMs: (task?.timeoutMs ?? 0) + WORKER_GRACE_MS });
  const wall = (Date.now() - started) / MS_PER_S;
  writeFileSync(`${cell.out}.log`, `exit ${ran.code}\n--- stdout\n${ran.out}\n--- stderr\n${ran.err}\n`);
  if (ran.code === 0 && existsSync(cell.out)) { console.log(`  ${cell.arm.name}/${cell.task}/rep${cell.rep}: ${ran.out.trim().split('\n').pop() ?? ''}`); return 'ok'; }
  const reason = `${ran.code === EXIT_INFRA ? 'infra' : `worker exit ${ran.code}`}: ${ran.err.slice(-ERROR_TAIL_CHARS)}`;
  rmSync(cell.out, { force: true });
  writeFileSync(cell.out, JSON.stringify(errorRecord(cell, attempt > 0 ? `retried: ${reason}` : reason, wall), null, 1));
  console.log(`  ${cell.arm.name}/${cell.task}/rep${cell.rep}: ${reason.split('\n')[0] ?? ''}`);
  return ran.code === EXIT_INFRA ? 'infra' : 'worker_error';
}

async function main() {
  const p = plan();
  mkdirSync(p.out, { recursive: true });
  const cells = pending(p);
  console.log(`cells to run: ${cells.length} (parallel ${p.parallel})`);
  let infra = 0;
  let next = 0;
  const lane = async () => {
    while (next < cells.length && infra < INFRA_FUSE) {
      const cell = cells[next++];
      if (!cell) return;
      let status = await runCell(cell, 0);
      if (status !== 'ok') status = await runCell(cell, 1);
      if (status === 'infra') infra += 1;
    }
  };
  await Promise.all(Array.from({ length: p.parallel }, lane));
  if (infra >= INFRA_FUSE) { console.error(`stopped: ${infra} infra aborts`); process.exit(EXIT_INFRA); }
  console.log('battery complete');
}

await main();
