import { z } from 'zod';
import { addEvalCase, dropEvalCase, evalCasesOf, getEvalCase, getProject, getTask, listEvalCasesIn, setEvalCase, type EvalCase, type EvalCaseState, type Project } from '../db.js';
import { CommandError, define, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { checksOf, commandCheckShape, draftFromTask, pathCheckShape, rubricOf } from './caseDraft.js';
import { graderCheck, storedCase, type CheckOutcome } from './evalPrograms.js';

const MAX_TEXT_CHARS = 20_000;
const MAX_CHECKS = 8;
const MAX_RUBRIC = 20;
const NOTE_CHARS = 4000;
const FILE_HEADER = /^diff --git a\/(.+?) b\//gm;

export function evalProject(actor: Actor, given: string): Project {
  if (actor.kind === 'agent') throw new CommandError('forbidden', m().evals.notForTaskAgents);
  const project = getProject(given);
  if (!project || (actor.kind === 'lead' && actor.projectId !== given)) throw new CommandError('not_found', m().projectMissing);
  return project;
}
const reach = (id: string, actor: Actor): { row: EvalCase; project: Project } => {
  const row = getEvalCase(id);
  if (!row) throw new CommandError('not_found', m().evals.caseMissing);
  return { row, project: evalProject(actor, row.project_id) };
};

export const shownCase = (row: EvalCase) => {
  const { reference, checks: _checks, rubric: _rubric, ...rest } = row;
  return { ...rest, checks: checksOf(row).map((check) => (check.kind === 'path' ? check : { ...check, files: Object.keys(check.files) })), rubric: rubricOf(row), reference_files: [...reference.matchAll(FILE_HEADER)].flatMap((found) => found[1] ?? []) };
};

const running = new Set<string>();

function verdictOf(outcome: CheckOutcome): { state: EvalCaseState; note: string } {
  if (outcome.kind === 'broken') return { state: 'draft', note: m().evals.checkBroken(outcome.said) };
  const { bare, solved, ok } = outcome.checked;
  if (ok) return { state: 'ready', note: solved.length ? m().evals.checkedOk(bare.score) : m().evals.checkedNoReference(bare.score) };
  const failing = solved.filter((grade) => grade.score < 1);
  if (!failing.length) return { state: 'draft', note: m().evals.barePasses(bare.score, bare.notes.join('\n')) };
  const scores = solved.map((grade) => grade.score).join(', ');
  const notes = failing.flatMap((grade) => grade.notes).join('\n');
  return failing.length < solved.length ? { state: 'flaky', note: m().evals.flaky(scores, notes) } : { state: 'draft', note: m().evals.referenceFails(scores, notes) };
}

async function checkNow(row: EvalCase, project: Project): Promise<void> {
  running.add(row.id);
  try {
    const { state, note } = verdictOf(await graderCheck(storedCase(row, project)));
    if (getEvalCase(row.id)?.updated === row.updated) setEvalCase(row.id, { state, check_note: note.slice(0, NOTE_CHARS) });
  } finally { running.delete(row.id); }
}

function unready(row: EvalCase): string {
  if (!row.start_commit) return m().evals.noStart;
  const commands = checksOf(row).flatMap((check) => (check.kind === 'command' && !check.info ? [check] : []));
  if (!commands.length) return m().evals.noCommandCheck;
  return commands.some((check) => !check.command) ? m().evals.noCommand : '';
}

function startCheck(row: EvalCase, project: Project): EvalCase {
  const refusal = unready(row);
  if (refusal) return setEvalCase(row.id, { state: 'draft', check_note: refusal }) ?? row;
  const checking = setEvalCase(row.id, { state: 'checking', check_note: '' }) ?? row;
  void checkNow(checking, project);
  return checking;
}

export function recoverEvalChecks(): void {
  for (const row of listEvalCasesIn('checking')) if (!running.has(row.id)) setEvalCase(row.id, { state: 'draft', check_note: m().evals.checkInterrupted });
}

export const evalCaseFromTask = define({
  name: 'eval.case_from_task',
  effect: 'write',
  description: 'Save a finished task that was done well as an example (an eval case), so later changes to pipelines, agents and prompts can be judged on it. The case takes the request (title, description and acceptance criteria), the commit the task started from, the change that was merged as the reference, the tests that change touched and the project check, and the acceptance criteria as a rubric. It then checks itself in the background: the untouched tree must fail the checks and the reference must pass them twice. Answers with the example; its state becomes ready, draft with the reason, or flaky when the merged change passes only sometimes (a flaky example is left out of checks). Speak of it to the person as an example, not a case.',
  input: z.object({ task_id: z.string() }),
  run: async ({ task_id }, actor) => {
    const task = getTask(task_id);
    if (!task) throw new CommandError('not_found', m().taskNotFound);
    const project = evalProject(actor, task.project_id);
    if (task.status !== 'done' || task.kind !== 'task') throw new CommandError('conflict', m().evals.taskNotFinished);
    const made = addEvalCase(await draftFromTask(project, task));
    return shownCase(startCheck(made, project));
  },
});

export const evalCaseList = define({
  name: 'eval.case_list',
  effect: 'read',
  description: 'The eval cases of a project, newest first: the request, the commit it starts from, the checks with their commands, the rubric, the files of the reference change, the pipeline and agent the case is tied to, and its state (checking, ready, or draft with the reason in check_note).',
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }, actor) => evalCasesOf(evalProject(actor, project_id).id).map(shownCase),
});

export const evalCaseUpdate = define({
  name: 'eval.case_update',
  effect: 'write',
  description: 'Change an eval case: its title, the request the agent gets (remove hints the agent would not have had), its checks (a command check: name and shell command, and it keeps the files it places by its name; a path check: name, tool, rule, count, argument and equals) and its rubric. The case checks itself again afterwards.',
  input: z.object({
    id: z.string(),
    title: z.string().trim().min(1).max(MAX_TEXT_CHARS).optional(),
    request: z.string().trim().min(1).max(MAX_TEXT_CHARS).optional(),
    checks: z.array(z.union([pathCheckShape, commandCheckShape.pick({ kind: true, name: true, info: true, command: true })])).min(1).max(MAX_CHECKS).optional().describe('Every check: a command check passes when the shell command exits 0 in the finished tree; a path check counts the calls of a tool in the recorded run (main check for what the lead agent did, optional for code; prefer not_called for dangerous actions and never copy the exact steps of the reference, another good path would fail)'),
    rubric: z.array(z.string().trim().min(1)).max(MAX_RUBRIC).optional(),
  }),
  run: ({ id, title, request, checks, rubric }, actor) => {
    const { row, project } = reach(id, actor);
    const kept = new Map(checksOf(row).flatMap((check) => (check.kind === 'command' ? [[check.name, check.files] as const] : [])));
    const changed = setEvalCase(id, {
      ...(title ? { title } : {}), ...(request ? { request } : {}), ...(rubric ? { rubric: JSON.stringify(rubric) } : {}),
      ...(checks ? { checks: JSON.stringify(checks.map((check) => (check.kind === 'path' ? check : { ...check, files: kept.get(check.name) ?? {} }))) } : {}),
    }) ?? row;
    return shownCase(startCheck(changed, project));
  },
});

export const evalCaseCheck = define({
  name: 'eval.case_check',
  effect: 'write',
  description: 'Check an eval case again: the untouched tree must fail its checks and the reference must pass them twice. Runs in the background; the state becomes ready or draft with the reason.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => { const { row, project } = reach(id, actor); return shownCase(startCheck(row, project)); },
});

export const evalCaseDelete = define({
  name: 'eval.case_delete',
  effect: 'destructive',
  description: 'Delete an eval case. Past runs keep their results.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => { reach(id, actor); dropEvalCase(id); return { ok: true }; },
});
