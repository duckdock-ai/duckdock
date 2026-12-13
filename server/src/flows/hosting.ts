import { type Held, type StepResult, ends, holds, waits, isHeld } from '../shapes/stepResult.shared.js';
import { z } from 'zod';
import { flowStore, type Project, type Stage, type Task } from '../db.js';
import { STEP } from '../shapes/steps.shared.js';
import { git, gitWith } from '../platform/gitRun.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { runProgram, type ShellResult } from '../platform/shell.js';
import { commitPending } from '../platform/git.js';
import { NO_ACCESS, remoteAccess, type HostAccess } from '../services/hostAccess.js';
import { withTask } from './stepText.js';

const HOSTING_TOOL = 'gh';
const TOOL_TIMEOUT_MS = 60_000;
const TOOL_OUTPUT_CHARS = 4000;
const MINUTE_MS = 60_000;
export const CHECKS_POLL_MS = 30_000;
export const CHECKS_WITHIN_MS = 3_600_000;
export const DEFAULT_REMOTE = 'origin';

export type HostingResult = StepResult;

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function toolIn(cwd: string, access: HostAccess, args: string[]): Promise<ShellResult> {
  const ran = await runProgram(HOSTING_TOOL, args, { cwd, timeoutMs: TOOL_TIMEOUT_MS, tail: TOOL_OUTPUT_CHARS, env: access.tool });
  return { ok: ran.ok, output: access.hide(ran.output) };
}

const pullView = z.object({ url: z.string(), state: z.string() });
async function openPull(at: Place, branch: string): Promise<string | null> {
  const seen = await toolIn(at.cwd, at.access, ['pr', 'view', branch, '--json', 'url,state']);
  const pull = seen.ok ? readJson(seen.output, pullView) : undefined;
  return pull?.state === 'OPEN' ? pull.url : null;
}

export async function accessOf(cwd: string, remote: string, task: Pick<Task, 'author'>): Promise<HostAccess> {
  const url = (await git(cwd, 'remote', 'get-url', remote).catch(() => '')).trim();
  return url ? remoteAccess(url, task) : NO_ACCESS;
}

interface Place { cwd: string; branch: string; remote: string; access: HostAccess }
async function placeOf(task: Task, stage: Stage): Promise<Place | Held> {
  if (!task.worktree || !task.branch) return holds(m().noWorktree);
  if (!(await toolIn(task.worktree, NO_ACCESS, ['--version'])).ok) return holds(m().hostingToolMissing(stage.name, HOSTING_TOOL));
  const remote = stage.settings?.remote?.trim() || DEFAULT_REMOTE;
  try { return { cwd: task.worktree, branch: task.branch, remote, access: await accessOf(task.worktree, remote, task) }; }
  catch (e) { return holds(m().hostAccessFailed(stage.name, said(e))); }
}

export async function pullStep(task: Task, project: Project, stage: Stage): Promise<HostingResult> {
  const at = await placeOf(task, stage);
  if (isHeld(at)) return at;
  const { cwd, branch, remote, access } = at;
  try { await commitPending(task); await gitWith(cwd, access.env, ['push', '--set-upstream', remote, branch]); }
  catch (e) { return holds(m().pushFailed(remote, access.hide(said(e)))); }
  const already = await openPull(at, branch);
  if (already) return ends('pass', { note: m().pullUpdated(stage.name, already), output: { command: `git push ${remote} ${branch}`, passed: true, output: already } });
  const given = stage.settings ?? {};
  const title = withTask(given.pull_title?.trim() || task.title, task);
  const body = withTask(given.pull_body?.trim() || task.description || task.title, task);
  const made = await toolIn(cwd, access, ['pr', 'create', '--head', branch, '--base', given.into?.trim() || project.base_branch, '--title', title, '--body', body, ...(given.pull_draft === 'on' ? ['--draft'] : [])]);
  if (!made.ok) return holds(m().pullFailed(stage.name, made.output));
  const url = made.output.split('\n').findLast((line) => line.startsWith('http')) ?? made.output;
  return ends('pass', { note: m().pullOpened(stage.name, url), output: { command: `${HOSTING_TOOL} pr create`, passed: true, output: url } });
}

const checkRows = z.array(z.object({ name: z.string(), bucket: z.string(), link: z.string().default('') }));
const SETTLED_WELL = ['pass', 'skipping'];
const SETTLED_BADLY = ['fail', 'cancel'];

export async function checksStep(task: Task, stage: Stage, since: number, withinMs: number): Promise<HostingResult> {
  const at = await placeOf(task, stage);
  if (isHeld(at)) return at;
  const { cwd, branch, access } = at;
  const read = await toolIn(cwd, access, ['pr', 'checks', branch, '--json', 'name,bucket,link']);
  const rows = readJson(read.output, checkRows, []);
  const failed = rows.filter((r) => SETTLED_BADLY.includes(r.bucket));
  const listed = rows.map((r) => `${r.bucket}  ${r.name}  ${r.link}`).join('\n');
  const output = { command: `${HOSTING_TOOL} pr checks ${branch}`, passed: !failed.length, output: listed || read.output };
  if (failed.length) return ends('fail', { note: m().checksFailed(stage.name, failed.map((r) => r.name).join(', ')), input: m().checksFailedInput(failed.map((r) => `${r.name} ${r.link}`.trim()).join('\n')), output });
  if (rows.length && rows.every((r) => SETTLED_WELL.includes(r.bucket))) return ends('pass', { note: m().checksPassed(stage.name, rows.length), output });
  if (Date.now() - since > withinMs) return holds(m().checksTimedOut(stage.name, Math.round(withinMs / MINUTE_MS), listed || read.output));
  return waits(Date.now() + CHECKS_POLL_MS);
}

const kept = z.object({ passed: z.boolean(), output: z.string() });
export interface PullState { url: string; checks: 'passed' | 'failed' | '' }

export function pullOf(taskId: string): PullState | null {
  const opened = flowStore.lastDone(taskId, STEP.pull);
  const request = opened && readJson(opened.output, kept, { passed: false, output: '' });
  const url = request?.output.split('\n').findLast((line) => line.startsWith('http')) ?? '';
  if (!opened || !url) return null;
  const read = flowStore.lastDone(taskId, STEP.checks);
  if (!read || read.started < opened.started) return { url, checks: '' };
  return { url, checks: readJson(read.output, kept, { passed: false, output: '' }).passed ? 'passed' : 'failed' };
}

