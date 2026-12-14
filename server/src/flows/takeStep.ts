import { z } from 'zod';
import { flowStore, getTask, type Project, type Stage, type Task } from '../db.js';
import { git, mergeBranchIn } from '../platform/git.js';
import { joinConflictInput } from './joinStep.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { PASS } from '../shapes/pipeline.shared.js';
import { JOIN_CONFLICT } from '../shapes/join.shared.js';
import { ends, holds, type StepResult } from '../shapes/stepResult.shared.js';
import { withTask } from './stepText.js';
import { stepType } from './steps.js';

const joinedShape = z.object({ branches: z.array(z.object({ label: z.string(), branch: z.string().optional() }).loose()) }).loose();

function labelled(task: Task, asked: string): string | undefined {
  const steps = task.run_id ? flowStore.steps(task.run_id) : [];
  const joined = steps.filter((one) => one.status === 'done' && stepType(one.kind)?.joins === true).reverse();
  for (const one of joined) {
    const found = readJson(one.output, joinedShape.nullable(), null)?.branches.find((branch) => branch.label.toLowerCase() === asked.toLowerCase());
    if (found?.branch) return found.branch;
  }
  return undefined;
}

export async function takeStep(task: Task, project: Project, stage: Stage): Promise<StepResult> {
  const asked = withTask(stage.settings?.take ?? '', task).trim();
  const branch = labelled(task, asked) ?? asked;
  const known = branch ? await git(project.repo_path, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`).then(() => true, () => false) : false;
  if (!known) return holds(m().takeMissing(stage.name, asked));
  const worktree = getTask(task.id)?.worktree ?? task.worktree;
  if (!worktree) return holds(m().takeMissing(stage.name, asked));
  const files = await mergeBranchIn(worktree, branch);
  if (files.length) return ends(JOIN_CONFLICT, { note: m().takeConflict(stage.name, branch, files.join(', ')), input: joinConflictInput(branch, files.join('\n')) });
  return ends(PASS, { note: m().taken(stage.name, branch), output: { branch } });
}
