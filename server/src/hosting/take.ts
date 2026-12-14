import { changePull, deleteTask, startWatch, getProject, getPull, listAgents, setTask, shownPull, type Agent, type PullRequestRow, type Task } from '../db.js';
import { CommandError, type Actor } from '../platform/command.js';
import { ensureWorktree, TASK_BRANCHES } from '../platform/git.js';
import { gitWith } from '../platform/gitRun.js';
import { m } from '../platform/i18n.js';
import { NO_ACCESS, remoteAccess } from '../services/hostAccess.js';
import { isLive } from '../shapes/pulls.shared.js';
import { taskCreate, taskUpdate } from '../tasks/taskCommands.js';
import { GITHUB, readPull, type PullRead } from './github.js';
import { asHostConnection, reposOf, samePlace, syncConnection } from './repos.js';
import { limitsOf, watchSpan } from './watchLimits.js';
import { WATCHING_IDS } from '../flows/steps.js';

export const TAKE_KINDS = ['review', 'finish', 'watch'] as const;
export type TakeKind = (typeof TAKE_KINDS)[number];
const TRUSTED = ['OWNER', 'MEMBER', 'COLLABORATOR'];
const BODY_CHARS = 8000;
const ROLES: Record<TakeKind, string> = { review: 'reviewer', finish: 'coder', watch: 'coder' };


function agentFor(kind: TakeKind): Agent {
  const reads = kind === 'review';
  const fitting = listAgents().filter((agent) => (agent.read_only === 1) === reads);
  const chosen = fitting.find((agent) => agent.role === ROLES[kind]) ?? fitting[0];
  if (!chosen) throw new CommandError('invalid', m().pullNoAgent(m().pullAgentKinds[kind]));
  return chosen;
}

function checksText(row: PullRequestRow): string {
  const shown = shownPull(row);
  const { passed, failed, running } = shown.checks_counts;
  return shown.checks ? `${shown.checks} (✓ ${passed}, ✗ ${failed}, ● ${running})` : '';
}

function bodyPart(kind: TakeKind, fresh: PullRead | null): string {
  const body = fresh?.body?.trim().slice(0, BODY_CHARS) ?? '';
  if (!body) return '';
  const trusted = TRUSTED.includes(fresh?.author_association ?? '');
  return kind !== 'review' && !trusted ? m().pullBodyHidden : `${m().pullBodyHeading}\n\n${body}`;
}

function brief(kind: TakeKind, row: PullRequestRow, fresh: PullRead | null): string {
  const head = row.head_repo && row.head_repo.toLowerCase() !== row.repo.toLowerCase() ? `${row.head_repo}:${row.head_ref}` : row.head_ref;
  const facts = m().pullFacts({ repo: row.repo, number: row.number, url: row.url, author: row.author, base: row.base_ref, head, checks: checksText(row), comments: row.comments, threads: row.threads_open });
  const ask = { review: m().pullReviewAsk, finish: m().pullFinishAsk, watch: m().pullWatchAsk }[kind];
  return [facts, ask, bodyPart(kind, fresh)].filter(Boolean).join('\n\n');
}

async function freshOf(row: PullRequestRow): Promise<PullRead | null> {
  const c = syncConnection(GITHUB, row.site);
  return c ? (await readPull(asHostConnection(c), row.repo, row.number)).pull : null;
}

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function fetchInto(task: Task, kind: TakeKind, row: PullRequestRow, remoteUrl: string, repoPath: string): Promise<string> {
  const branch = `${TASK_BRANCHES}${task.id}-pr-${row.number}`;
  const fork = shownPull(row).fork;
  const from = kind !== 'review' && fork ? `${row.site}/${row.head_repo}.git` : remoteUrl;
  const source = kind === 'review' ? `refs/pull/${row.number}/head` : `refs/heads/${row.head_ref}`;
  let access = NO_ACCESS;
  try {
    access = await remoteAccess(from, task);
    await gitWith(repoPath, access.env, ['fetch', '--no-tags', from, `+${source}:refs/heads/${branch}`]);
  } catch (e) { throw new CommandError('invalid', m().pullFetchFailed(access.hide(said(e)))); }
  return branch;
}

export async function takePull(input: { project_id: string; id: string; watch?: boolean }, kind: TakeKind, actor: Actor): Promise<Task> {
  const row = getPull(input.id);
  const project = getProject(input.project_id);
  if (!row || !project) throw new CommandError('not_found', m().pullNotFound);
  if (row.task_id) throw new CommandError('conflict', m().pullHasTask);
  if (!isLive(row)) throw new CommandError('conflict', m().pullNotLive);
  const remote = (await reposOf(project)).find((one) => samePlace(one, row));
  if (!remote) throw new CommandError('invalid', m().pullNoRepo);
  const fresh = await freshOf(row);
  if (fresh && fresh.state !== 'open') throw new CommandError('conflict', m().pullNotLive);
  if (kind !== 'review' && shownPull(row).fork && !(fresh?.maintainer_can_modify ?? row.can_modify === 1)) throw new CommandError('conflict', m().pullForkLocked);
  const agent = agentFor(kind);
  const title = { review: m().pullReviewTitle, finish: m().pullFinishTitle, watch: m().pullWatchTitle }[kind](row.number, row.title);
  const task = taskCreate.run(taskCreate.input.parse({ project_id: project.id, title, description: brief(kind, row, fresh), agent_id: agent.id }), actor);
  try {
    const branch = await fetchInto(task, kind, row, remote.url, project.repo_path);
    const place = await ensureWorktree(project, { ...task, branch });
    setTask(task.id, { branch, worktree: place.worktree }, false);
  } catch (e) { deleteTask(task.id); throw e; }
  changePull(row.id, { task_id: task.id, origin: 'taken' });
  if (kind === 'watch' || input.watch) startWatch(task.id, row.id, Date.now() + watchSpan(limitsOf()));
  if (kind === 'watch') setTask(task.id, { stage_id: WATCHING_IDS.watch }, false);
  return taskUpdate.run(taskUpdate.input.parse({ id: task.id, status: 'ready' }), actor);
}
