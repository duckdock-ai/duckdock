import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readRecord } from '../record.js';
import { cellRoot } from '../lib/places.js';
import { hostEnv, sh } from '../lib/shell.js';

const SUITE = join(import.meta.dirname, 'index.ts');
const SOURCE = join(import.meta.dirname, '..');
const CHECKOUT = resolve(SOURCE, '..', '..');
const RUNTIME = 'duckdock';
const REPS = 2;
const FULL = 1;
const RUN_TIMEOUT_MS = 900_000;

async function step(script: string, args: string[]): Promise<string> {
  const ran = await sh(['bun', join(SOURCE, script), ...args], { cwd: CHECKOUT, env: hostEnv(), timeoutMs: RUN_TIMEOUT_MS });
  console.log(ran.out);
  if (ran.code !== 0) throw new Error(`${script} exited ${ran.code}: ${ran.err}`);
  return ran.out;
}

function verdicts(out: string): string[] {
  const records = readdirSync(out).filter((name) => name.endsWith('.json') && !name.endsWith('.transcript.json')).flatMap((name) => readRecord(join(out, name)) ?? []);
  if (records.length !== REPS) return [`expected ${REPS} cells, found ${records.length}`];
  return records.flatMap((r) => [
    ...(r.score < FULL ? [`rep ${r.rep} scored ${r.score} (${r.outcome}): ${r.notes.join('; ')}`] : []),
    ...(Object.keys(r.run_runtimes).some((runtime) => runtime !== RUNTIME) ? [`rep ${r.rep} ran on ${Object.keys(r.run_runtimes).join(', ')}`] : []),
  ]);
}

async function main() {
  const out = mkdtempSync(join(cellRoot(), 'mechanics-'));
  try {
    await step('graders.ts', [`--suite=${SUITE}`]);
    await step('orchestrator.ts', [`--arms=ci=${CHECKOUT}`, `--runtimes=${RUNTIME}`, `--suite=${SUITE}`, '--scripted', `--reps=${REPS}`, '--parallel=1', `--out=${out}`]);
    await step('report.ts', [out]);
    const wrong = verdicts(out);
    for (const line of wrong) console.error(line);
    process.exitCode = wrong.length ? 1 : 0;
  } finally { rmSync(out, { recursive: true, force: true }); }
}

await main();
