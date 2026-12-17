import { z } from 'zod';
import { evidenceOfTask, firstRunStart, type EvalCase, type Project, type Task } from '../db.js';
import { git } from '../platform/git.js';
import { m } from '../platform/i18n.js';
import { deliveredOf } from '../platform/merge.shared.js';
import { listOf, readJson } from '../platform/stored.js';
import { taskCriteria } from '../shapes/pipeline.shared.js';

const TEST_PATH = /(^|\/)(tests?|__tests__|spec)\/|[._-](test|spec)\.[^/]+$|(^|\/)test_[^/]+$/i;
const MAX_TEST_FILE_CHARS = 200_000;
const CRITERIA_HEADING = 'Acceptance criteria:';

export const checkShape = z.object({ name: z.string().trim().min(1), command: z.string().trim(), files: z.record(z.string(), z.string()).default({}) });
export type CaseCheck = z.infer<typeof checkShape>;
export const checksOf = (row: Pick<EvalCase, 'checks'>): CaseCheck[] => readJson(row.checks, listOf(checkShape), []);
export const rubricOf = (row: Pick<EvalCase, 'rubric'>): string[] => readJson(row.rubric, listOf(z.string()), []);

export type CaseDraft = Omit<EvalCase, 'id' | 'state' | 'check_note' | 'created' | 'updated'>;

function startOf(task: Task): string {
  if (task.start_commit) return task.start_commit;
  const based = evidenceOfTask(task.id).filter((record) => record.base).at(-1)?.base;
  return based ?? deliveredOf(task.delivered)?.before ?? '';
}

const missing = (): null => null;

async function referenceOf(project: Project, task: Task, start: string): Promise<{ patch: string; tests: Record<string, string> }> {
  const delivered = deliveredOf(task.delivered);
  if (!delivered || delivered.after === delivered.before) return { patch: '', tests: {} };
  const paths = delivered.files.map((file) => file.path);
  const patch = await git(project.repo_path, 'diff', '--binary', start, delivered.after, ...(paths.length ? ['--', ...paths] : []));
  const tests: Record<string, string> = {};
  for (const path of paths.filter((one) => TEST_PATH.test(one))) {
    const text = await git(project.repo_path, 'show', `${delivered.after}:${path}`).catch(missing);
    if (text !== null && text.length <= MAX_TEST_FILE_CHARS) tests[path] = text;
  }
  return { patch, tests };
}

function requestOf(task: Task): string {
  const criteria = taskCriteria(task).map((criterion) => `- ${criterion.text}`);
  return [task.description.trim(), criteria.length ? [CRITERIA_HEADING, ...criteria].join('\n') : ''].filter(Boolean).join('\n\n');
}

function checksFor(project: Project, tests: Record<string, string>): CaseCheck[] {
  const command = project.check_command.trim();
  const touched: CaseCheck[] = Object.keys(tests).length ? [{ name: m().evals.testsCheck, command, files: tests }] : [];
  return [...touched, { name: m().evals.projectCheck, command, files: {} }];
}

export async function draftFromTask(project: Project, task: Task): Promise<CaseDraft> {
  const start = startOf(task);
  const { patch, tests } = start ? await referenceOf(project, task, start) : { patch: '', tests: {} };
  return {
    project_id: project.id, task_id: task.id, title: task.title, request: requestOf(task) || task.title, start_commit: start, started_at: firstRunStart(task.id) ?? task.created, reference: patch,
    checks: JSON.stringify(checksFor(project, tests)), rubric: JSON.stringify(taskCriteria(task).map((criterion) => criterion.text)),
    pipeline_id: task.pipeline_id, agent_id: task.agent_id,
    tokens_in: task.tokens_in, tokens_out: task.tokens_out, cache_read: task.cache_read, cache_write: task.cache_write, cache_write_hour: task.cache_write_hour, weighted: task.weighted,
  };
}
