import { z } from 'zod';
import type { Stage, Task } from '../db.js';
import { git } from '../platform/gitRun.js';
import { m } from '../platform/i18n.js';
import type { MergeMethod } from '../platform/merge.shared.js';
import { readJson } from '../platform/stored.js';
import { signedReply } from '../services/serviceCommands.js';
import { PASS } from '../shapes/pipeline.shared.js';
import { ends, holds, isHeld, type Held, type StepResult, type Waiting } from '../shapes/stepResult.shared.js';
import { livePull } from './checksStep.js';
import { asHostConnection } from './repos.js';

export const MERGE_THROUGH = ['branch', 'pull'] as const;
const HOST_METHODS: Partial<Record<MergeMethod, string>> = { merge: 'merge', squash: 'squash', rebase: 'rebase' };
const SHORT_SHA = 7;
const answerShape = z.object({ message: z.string().default(''), sha: z.string().default('') });

export interface PullMerged { url: string; sha: string; head: string }
export async function mergePull(task: Task, stage: Stage, method: MergeMethod, title: string): Promise<PullMerged | Held> {
  const live = livePull(task, stage);
  if (isHeld(live)) return live;
  const hostMethod = HOST_METHODS[method];
  if (!hostMethod) return holds(m().pullMergeMethod(stage.name, method));
  const head = (await git(task.worktree ?? '', 'rev-parse', 'HEAD')).trim();
  const c = asHostConnection(live.acting);
  const body = JSON.stringify({ sha: head, merge_method: hostMethod, ...(title ? { commit_title: title } : {}) });
  const reply = await signedReply({ connection: c.id, viewer: c.viewer, method: 'PUT', path: `/repos/${live.pull.repo}/pulls/${live.pull.number}/merge`, body });
  const answer = readJson(reply.text, answerShape, { message: reply.text, sha: '' });
  if (!reply.ok) return holds(m().pullMergeRefused(stage.name, live.pull.url, answer.message || String(reply.status)));
  return { url: live.pull.url, sha: answer.sha, head };
}

export async function mergePullStep(task: Task, stage: Stage, method: MergeMethod, title: string): Promise<Exclude<StepResult, Waiting>> {
  const merged = await mergePull(task, stage, method, title);
  if (isHeld(merged)) return merged;
  return ends(PASS, { note: m().pullMergedNote(stage.name, merged.url, merged.head.slice(0, SHORT_SHA)), output: { url: merged.url, commit: merged.sha, head: merged.head } });
}
