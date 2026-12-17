import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { z } from 'zod';
import { MINUTE_MS, type BatteryTask } from '../battery/types.js';
import { tally, type Grade, type GradeContext, type ToolCall } from '../lib/grade.js';
import { hostEnv, sh } from '../lib/shell.js';

export const CASES_FILE = 'EVAL_CASES';
const CHECK_TIMEOUT_MS = 900_000;
const TAIL_CHARS = 600;
const DEFAULT_TIMEOUT_MINUTES = 30;

const commandShape = z.object({ kind: z.literal('command').default('command'), name: z.string(), command: z.string().min(1), files: z.record(z.string(), z.string()).default({}) });
const pathShape = z.object({ kind: z.literal('path'), name: z.string(), tool: z.string().min(1), rule: z.enum(['not_called', 'called', 'at_most']), count: z.number().int().min(0).default(0), argument: z.string().default(''), equals: z.string().default('') });
const checkShape = z.union([pathShape, commandShape]);
export const storedCase = z.object({
  id: z.string(),
  title: z.string(),
  request: z.string(),
  repo: z.string(),
  commit: z.string(),
  prepare: z.string().default(''),
  check_command: z.string().default(''),
  checks: z.array(checkShape).min(1),
  reference: z.string().default(''),
  archive: z.unknown().optional(),
  timeout_minutes: z.number().positive().default(DEFAULT_TIMEOUT_MINUTES),
});
export type StoredCase = z.infer<typeof storedCase>;
type Check = z.infer<typeof checkShape>;
type CommandCheck = z.infer<typeof commandShape>;
type PathCheck = z.infer<typeof pathShape>;

function placeFiles(checkout: string, files: Record<string, string>) {
  for (const [file, text] of Object.entries(files)) {
    const path = resolve(checkout, file);
    if (relative(checkout, path).startsWith('..')) throw new Error(`a check file leaves the tree: ${file}`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
}

async function ranCheck(checkout: string, check: CommandCheck): Promise<{ ok: boolean; tail: string }> {
  placeFiles(checkout, check.files);
  const ran = await sh(['sh', '-c', check.command], { cwd: checkout, env: hostEnv(), timeoutMs: CHECK_TIMEOUT_MS });
  return { ok: ran.code === 0, tail: `${ran.out}\n${ran.err}`.trim().slice(-TAIL_CHARS) };
}

const shownValue = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value));
const matching = (check: PathCheck, calls: ToolCall[]) => calls.filter((call) => call.tool === check.tool && (!check.argument || shownValue(call.input[check.argument]) === check.equals)).length;
const RULES: Record<PathCheck['rule'], (made: number, check: PathCheck) => boolean> = { not_called: (made) => made === 0, called: (made) => made > 0, at_most: (made, check) => made <= check.count };

export const gradeChecks = (checks: Check[]) => async (context: GradeContext): Promise<Grade> => {
  const score = tally();
  const { calls } = context;
  const counted = checks.filter((check) => check.kind === 'command' || calls !== null);
  for (const check of counted) {
    if (check.kind === 'path') {
      const made = matching(check, calls ?? []);
      score.check(1 / counted.length, RULES[check.rule](made, check), `${check.name} (${made})`);
      continue;
    }
    const ran = await ranCheck(context.checkout, check);
    score.check(1 / counted.length, ran.ok, ran.ok ? check.name : `${check.name}: ${ran.tail}`);
  }
  return score.grade();
};

export const caseTask = (one: StoredCase): BatteryTask => ({
  id: one.id,
  about: one.title,
  entry: { kind: 'task', title: one.title, description: one.request },
  source: { repo: one.repo, commit: one.commit },
  fixture: [],
  checkCommand: one.check_command,
  prepareCommand: one.prepare,
  knowledge: [],
  pipelines: [],
  routeOnly: false,
  archive: one.archive,
  timeoutMs: one.timeout_minutes * MINUTE_MS,
  grade: gradeChecks(one.checks),
  reference: { edits: [], patch: one.reference, context: {} },
});

export const readCases = (file: string): BatteryTask[] => z.array(storedCase).parse(JSON.parse(readFileSync(file, 'utf8'))).map(caseTask);
