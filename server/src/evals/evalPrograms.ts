import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { runBounded } from '../platform/shell.js';
import { readJson } from '../platform/stored.js';
import { checksOf, type CaseCheck } from './caseDraft.js';
import type { EvalCase, Project } from '../db.js';

export const DUCKDOCK_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const EVALS_SOURCE = join(DUCKDOCK_ROOT, 'evals', 'src');
export const CASE_SUITE = join(EVALS_SOURCE, 'cases', 'index.ts');
const GRADERS = join(EVALS_SOURCE, 'graders.ts');
const REGRADE = join(EVALS_SOURCE, 'regrade.ts');
const REGRADE_TIMEOUT_MS = 600_000;
export const CASES_ENV = 'EVAL_CASES';
const GRADER_CHECK_TIMEOUT_MS = 3_600_000;
const REFERENCE_RUNS = 2;
const ERROR_TAIL_CHARS = 1200;

export const evalsHome = (...parts: string[]): string => { const dir = join(DUCKDOCK_HOME, 'evals', ...parts); mkdirSync(dir, { recursive: true }); return dir; };

export interface StoredCase { id: string; title: string; request: string; repo: string; commit: string; prepare: string; check_command: string; checks: CaseCheck[]; reference: string; archive?: unknown }
export const storedCase = (row: EvalCase, project: Project, archive?: unknown): StoredCase => ({
  id: row.id, title: row.title, request: row.request, repo: project.repo_path, commit: row.start_commit, prepare: project.prepare_command, check_command: project.check_command,
  checks: checksOf(row), reference: row.reference, ...(archive === undefined ? {} : { archive }),
});

const gradeShape = z.object({ score: z.number(), notes: z.array(z.string()) });
const checkedShape = z.array(z.object({ id: z.string(), ok: z.boolean(), bare: gradeShape, solved: z.array(gradeShape) }));
export type GraderChecked = z.infer<typeof checkedShape>[number];
export type CheckOutcome = { kind: 'checked'; checked: GraderChecked } | { kind: 'broken'; said: string };

export async function graderCheck(stored: StoredCase): Promise<CheckOutcome> {
  const dir = evalsHome('checks');
  const named = join(dir, `${stored.id}-${randomUUID()}`);
  const cases = `${named}.json`;
  const out = `${named}.result.json`;
  writeFileSync(cases, JSON.stringify([stored]));
  const ran = await runBounded(process.execPath, [GRADERS, `--suite=${CASE_SUITE}`, `--reference-runs=${REFERENCE_RUNS}`, `--out=${out}`], { cwd: DUCKDOCK_ROOT, env: { ...process.env, [CASES_ENV]: cases }, timeoutMs: GRADER_CHECK_TIMEOUT_MS });
  const checked = existsSync(out) ? readJson(readFileSync(out, 'utf8'), checkedShape, [])[0] : undefined;
  for (const file of [cases, out]) rmSync(file, { force: true });
  return checked ? { kind: 'checked', checked } : { kind: 'broken', said: `${ran.stdout}${ran.stderr}`.trim().slice(-ERROR_TAIL_CHARS) };
}

export async function regradeFolder(folder: string, stored: StoredCase[]): Promise<string> {
  const cases = join(folder, 'regrade.json');
  writeFileSync(cases, JSON.stringify(stored));
  const ran = await runBounded(process.execPath, [REGRADE, `--out=${folder}`], { cwd: DUCKDOCK_ROOT, env: { ...process.env, [CASES_ENV]: cases }, timeoutMs: REGRADE_TIMEOUT_MS });
  rmSync(cases, { force: true });
  return ran.code === 0 ? '' : `${ran.stdout}${ran.stderr}`.trim().slice(-ERROR_TAIL_CHARS);
}
