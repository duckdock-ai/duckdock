import { type Held, type StepResult, ends, holds, isHeld } from '../shapes/stepResult.shared.js';
import { z } from 'zod';
import { openedByStep, pullsOfTask, type PullRequestRow, type Project, type Stage, type Task } from '../db.js';
import { announce } from '../platform/lifecycle.js';
import { isLive } from '../shapes/pulls.shared.js';
import { git, gitWith } from '../platform/gitRun.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { runProgram, type ShellResult } from '../platform/shell.js';
import { commitPending } from '../platform/git.js';
import { NO_ACCESS, addressOf, hostOf, remoteAccess, scpParts, type HostAccess } from '../services/hostAccess.js';
import { withTask } from './stepText.js';

export const checksFailedInput = (list: string) => `The checks of the pull request failed. Fix the cause and hand the work over again.\n\n${list}`;

const HOSTING_TOOL = 'gh';
const TOOL_TIMEOUT_MS = 60_000;
const TOOL_OUTPUT_CHARS = 4000;
export const CHECKS_WITHIN_MS = 3_600_000;
export const DEFAULT_REMOTE = 'origin';

export type HostingResult = StepResult;

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function toolIn(cwd: string, access: HostAccess, args: string[]): Promise<ShellResult> {
  const ran = await runProgram(HOSTING_TOOL, args, { cwd, timeoutMs: TOOL_TIMEOUT_MS, tail: TOOL_OUTPUT_CHARS, env: access.tool });
  return { ok: ran.ok, output: access.hide(ran.output) };
}

const pullView = z.object({ url: z.string(), state: z.string() });
async function openPull(at: Place, branch: string, into: Into): Promise<string | null> {
  const seen = await toolIn(at.cwd, at.access, ['pr', 'view', into.fork ? `${ownerOf(into.fork)}:${branch}` : branch, ...into.repo, '--json', 'url,state']);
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

const WRITE_ROLES = ['WRITE', 'MAINTAIN', 'ADMIN'];
const GIT_SUFFIX = /\.git$/;
const SLUG = /^[^/\s]+\/[^/\s]+$/;
const repoView = z.object({ viewerPermission: z.string() });
interface Into { repo: string[]; fork: string | null; target: string; access: HostAccess }
const ownerOf = (slug: string) => slug.split('/')[0] ?? slug;

async function slugOf(cwd: string, remote: string): Promise<{ slug: string; site: string } | null> {
  const url = (await git(cwd, 'config', '--get', `remote.${remote}.url`).catch(() => '')).trim();
  const address = addressOf(url);
  if (!address || hostOf(address.host).service !== 'github') return null;
  const scp = scpParts(url);
  const path = scp ? scp[2] ?? '' : URL.canParse(url) ? new URL(url).pathname : '';
  const slug = path.replace(/^\/+|\/+$/g, '').replace(GIT_SUFFIX, '');
  return SLUG.test(slug) ? { slug, site: address.site } : null;
}

async function intoOf(task: Task, at: Place): Promise<Into> {
  const same: Into = { repo: [], fork: null, target: at.remote, access: at.access };
  const upstream = await slugOf(at.cwd, at.remote);
  if (!upstream) return same;
  const seen = await toolIn(at.cwd, at.access, ['repo', 'view', upstream.slug, '--json', 'viewerPermission']);
  const role = seen.ok ? readJson(seen.output, repoView)?.viewerPermission : undefined;
  if (!role || WRITE_ROLES.includes(role)) return same;
  const made = await toolIn(at.cwd, at.access, ['api', '-X', 'POST', `repos/${upstream.slug}/forks`, '--jq', '.full_name']);
  const fork = made.output.trim();
  if (!made.ok || !SLUG.test(fork)) throw new Error(m().forkFailed(upstream.slug, made.output));
  const target = `${upstream.site}/${fork}.git`;
  return { repo: ['--repo', upstream.slug], fork, target, access: await remoteAccess(target, task) };
}

const PULL_ADDRESS = /^\/([^/]+\/[^/]+)\/pull\/(\d+)\/?$/;
function notePull(task: Task, url: string, title: string, head: string, fork: string | null): void {
  const address = addressOf(url);
  const parts = address && URL.canParse(url) ? PULL_ADDRESS.exec(new URL(url).pathname) : null;
  const service = address ? hostOf(address.host).service : null;
  if (!address || !parts?.[1] || !parts[2] || !service || !task.branch) return;
  const place = { site: address.site, repo: parts[1] };
  openedByStep({ ...place, host: service, number: Number(parts[2]), url, head_ref: head, head_repo: fork ?? '', title }, task.id);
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

async function pushedHead(task: Task, at: Place, head: string): Promise<Into | Held> {
  let into: Into = { repo: [], fork: null, target: at.remote, access: at.access };
  try {
    into = await intoOf(task, at);
    await commitPending(task);
    const refused = await pushRefused(task);
    if (refused) return holds(refused);
    await gitWith(at.cwd, into.access.env, ['push', ...(into.fork ? [] : ['--set-upstream']), into.target, `${at.branch}:refs/heads/${head}`]);
    return into;
  } catch (e) { return holds(m().pushFailed(into.fork ?? at.remote, into.access.hide(at.access.hide(said(e))))); }
}

async function sendPull(task: Task, project: Project, stage: Stage): Promise<HostingResult> {
  const at = await placeOf(task, stage);
  if (isHeld(at)) return at;
  const given = stage.settings ?? {};
  const head = withTask(given.pull_branch?.trim() ?? '', task) || at.branch;
  const into = await pushedHead(task, at, head);
  if (isHeld(into)) return into;
  const title = withTask(given.pull_title?.trim() || task.title, task);
  const already = await openPull(at, head, into);
  if (already) { notePull(task, already, title, head, into.fork); return ends('pass', { note: m().pullUpdated(stage.name, already), output: { command: `git push ${into.fork ?? at.remote} ${head}`, passed: true, output: already } }); }
  const body = withTask(given.pull_body?.trim() || task.description || task.title, task);
  const made = await toolIn(at.cwd, at.access, ['pr', 'create', ...into.repo, '--head', into.fork ? `${ownerOf(into.fork)}:${head}` : head, '--base', given.into?.trim() || project.base_branch, '--title', title, '--body', body, ...(given.pull_draft === 'on' ? ['--draft'] : [])]);
  if (!made.ok) return holds(m().pullFailed(stage.name, made.output));
  const url = made.output.split('\n').findLast((line) => line.startsWith('http')) ?? made.output;
  notePull(task, url, title, head, into.fork);
  return ends('pass', { note: m().pullOpened(stage.name, url), output: { command: `${HOSTING_TOOL} pr create`, passed: true, output: url } });
}
