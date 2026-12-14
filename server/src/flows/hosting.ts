import { type Held, type StepResult, ends, holds, waits, isHeld } from '../shapes/stepResult.shared.js';
import { z } from 'zod';
import { changePull, openedByStep, pullsOfTask, type PullRequestRow, type Project, type Stage, type Task } from '../db.js';
import { announce } from '../platform/lifecycle.js';
import { isLive, type CheckState } from '../shapes/pulls.shared.js';
import { git, gitWith } from '../platform/gitRun.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { runProgram, type ShellResult } from '../platform/shell.js';
import { commitPending } from '../platform/git.js';
import { NO_ACCESS, addressOf, hostOf, remoteAccess, type HostAccess } from '../services/hostAccess.js';
import { withTask } from './stepText.js';

export const checksFailedInput = (list: string) => `The checks of the pull request failed. Fix the cause and hand the work over again.\n\n${list}`;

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

const PULL_ADDRESS = /^\/([^/]+\/[^/]+)\/pull\/(\d+)\/?$/;
function notePull(task: Task, url: string, title: string): void {
  const address = addressOf(url);
  const parts = address && URL.canParse(url) ? PULL_ADDRESS.exec(new URL(url).pathname) : null;
  const service = address ? hostOf(address.host).service : null;
  if (!address || !parts?.[1] || !parts[2] || !service || !task.branch) return;
  const place = { site: address.site, repo: parts[1] };
  openedByStep({ ...place, host: service, number: Number(parts[2]), url, head_ref: task.branch, title }, task.id);
  announce('pullPushed', place);
}

const takenPull = (task: Task): PullRequestRow | undefined => pullsOfTask(task.id).find((row) => row.origin === 'taken');

export type PushGate = (task: Task, pull: PullRequestRow) => Promise<string | null>;
const pushGates: PushGate[] = [];
export const addPushGate = (gate: PushGate): void => { pushGates.push(gate); };
async function pushRefused(task: Task): Promise<string | null> {
  const pull = pullsOfTask(task.id).find(isLive);
  if (!pull) return null;
  for (const gate of pushGates) {
    const refused = await gate(task, pull);
    if (refused) return refused;
  }
  return null;
}

export async function pushToPull(task: Task, pull: PullRequestRow): Promise<string | null> {
  if (!task.worktree || !task.branch) return m().noWorktree;
  const target = `${pull.site}/${pull.head_repo || pull.repo}.git`;
  let access = NO_ACCESS;
  try {
    access = await remoteAccess(target, task);
    await commitPending(task);
    const refused = await pushRefused(task);
    if (refused) return refused;
    await gitWith(task.worktree, access.env, ['push', target, `${task.branch}:refs/heads/${pull.head_ref}`]);
  } catch (e) { return m().pushFailed(pull.head_repo || pull.repo, access.hide(said(e))); }
  announce('pullPushed', { site: pull.site, repo: pull.repo });
  return null;
}

async function pushToTaken(task: Task, stage: Stage, pull: PullRequestRow): Promise<HostingResult> {
  if (!isLive(pull)) return holds(m().pullTakenGone(stage.name, pull.url));
  const target = `${pull.site}/${pull.head_repo || pull.repo}.git`;
  const refused = await pushToPull(task, pull);
  if (refused) return holds(refused);
  return ends('pass', { note: m().pullUpdated(stage.name, pull.url), output: { command: `git push ${target} ${task.branch ?? ''}:${pull.head_ref}`, passed: true, output: pull.url } });
}

async function nothingToSend(task: Task, into: string): Promise<boolean> {
  if (!task.worktree || !task.branch) return false;
  await commitPending(task);
  const ahead = await git(task.worktree, 'rev-list', '--count', `${into}..HEAD`).catch(() => '');
  return ahead.trim() === '0';
}

export async function pullStep(task: Task, project: Project, stage: Stage): Promise<HostingResult> {
  const taken = takenPull(task);
  if (taken) return pushToTaken(task, stage, taken);
  if (await nothingToSend(task, stage.settings?.into?.trim() || project.base_branch)) return ends('pass', { note: m().pullNothing(stage.name) });
  return sendPull(task, project, stage);
}

async function sendPull(task: Task, project: Project, stage: Stage): Promise<HostingResult> {
  const at = await placeOf(task, stage);
  if (isHeld(at)) return at;
  const { cwd, branch, remote, access } = at;
  try {
    await commitPending(task);
    const refused = await pushRefused(task);
    if (refused) return holds(refused);
    await gitWith(cwd, access.env, ['push', '--set-upstream', remote, branch]);
  } catch (e) { return holds(m().pushFailed(remote, access.hide(said(e)))); }
  const given = stage.settings ?? {};
  const title = withTask(given.pull_title?.trim() || task.title, task);
  const already = await openPull(at, branch);
  if (already) { notePull(task, already, title); return ends('pass', { note: m().pullUpdated(stage.name, already), output: { command: `git push ${remote} ${branch}`, passed: true, output: already } }); }
  const body = withTask(given.pull_body?.trim() || task.description || task.title, task);
  const made = await toolIn(cwd, access, ['pr', 'create', '--head', branch, '--base', given.into?.trim() || project.base_branch, '--title', title, '--body', body, ...(given.pull_draft === 'on' ? ['--draft'] : [])]);
  if (!made.ok) return holds(m().pullFailed(stage.name, made.output));
  const url = made.output.split('\n').findLast((line) => line.startsWith('http')) ?? made.output;
  notePull(task, url, title);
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
  noteChecks(task, rows);
  if (failed.length) return ends('fail', { note: m().checksFailed(stage.name, failed.map((r) => r.name).join(', ')), input: checksFailedInput(failed.map((r) => `${r.name} ${r.link}`.trim()).join('\n')), output });
  if (rows.length && rows.every((r) => SETTLED_WELL.includes(r.bucket))) return ends('pass', { note: m().checksPassed(stage.name, rows.length), output });
  if (Date.now() - since > withinMs) return holds(m().checksTimedOut(stage.name, Math.round(withinMs / MINUTE_MS), listed || read.output));
  return waits(Date.now() + CHECKS_POLL_MS);
}

const RUNNING_BUCKETS = ['pending'];
function noteChecks(task: Task, rows: z.infer<typeof checkRows>): void {
  const counts = { passed: rows.filter((r) => r.bucket === 'pass').length, failed: rows.filter((r) => SETTLED_BADLY.includes(r.bucket)).length, running: rows.filter((r) => RUNNING_BUCKETS.includes(r.bucket)).length, skipped: rows.filter((r) => r.bucket === 'skipping').length };
  const checks: CheckState = counts.failed ? 'failing' : counts.running ? 'pending' : counts.passed ? 'passing' : '';
  const pull = pullsOfTask(task.id).find(isLive);
  if (pull && rows.length) changePull(pull.id, { checks, checks_counts: JSON.stringify(counts) });
}
