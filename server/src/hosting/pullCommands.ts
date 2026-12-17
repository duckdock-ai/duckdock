import { z } from 'zod';
import { getProject, getPull, getTask, liveWatchOf, markSeen, watchProblems, pullsIn, seenOf, shownPull, syncOf, type PullRequestRow } from '../db.js';
import { CommandError, define, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { mode } from '../people/people.ee.js';
import { viewerOf, visibleConnections } from '../services/connectionOwner.js';
import { PULL_FILTERS, isLive, livesFirst, type PullFilter, type PullList, type PullRefs, type PullSetup, type PullShown, type PullWaiting } from '../shapes/pulls.shared.js';
import { GITHUB } from './github.js';
import { reposOf } from './repos.js';
import { syncProject } from './sync.js';
import { takePull } from './take.js';
import { pullSetupSteps } from './pullSetup.js';

const ORIGIN = 'origin';
const loginsOf = (viewer: string): string[] => [...new Set(visibleConnections(viewer).filter((c) => c.service === GITHUB && c.ok && c.account).map((c) => c.account))];

async function projectPulls(projectId: string): Promise<{ rows: PullRequestRow[]; places: { site: string; repo: string }[] }> {
  const project = getProject(projectId);
  if (!project) throw new CommandError('not_found', m().taskNeedsProjectAndTitle);
  const repos = (await reposOf(project)).filter((one) => one.host === GITHUB);
  const places = [...new Map(repos.map((one) => [`${one.site} ${one.repo}`, { site: one.site, repo: one.repo }])).values()];
  return { rows: pullsIn(places), places };
}

const FILTERS: Record<PullFilter, (pull: PullShown, logins: string[]) => boolean> = {
  open: (pull) => isLive(pull),
  review_requested: (pull, logins) => isLive(pull) && pull.review_requested.some((login) => logins.includes(login)),
  inbox: (pull) => isLive(pull) && !pull.task_id,
  mine: (pull, logins) => isLive(pull) && logins.includes(pull.author),
  bots: (pull) => isLive(pull) && pull.author_bot,
  closed: (pull) => !isLive(pull),
};

export const pullList = define({
  name: 'pull.list',
  effect: 'read',
  description: 'The pull requests of the repositories a project pushes to, newest change first, with their state, checks, comments, review and the task each belongs to, if any. filter: open (default), review_requested (waiting for your review), inbox (open and without a task), mine, bots, closed. Also says when each repository was last read and what went wrong.',
  input: z.object({ project_id: z.string(), filter: z.enum(PULL_FILTERS).default('open') }),
  run: async ({ project_id, filter }, actor): Promise<PullList> => {
    const { rows, places } = await projectPulls(project_id);
    const logins = loginsOf(viewerOf(actor));
    const pulls = livesFirst(rows.map(shownPull)).filter((pull) => FILTERS[filter](pull, logins));
    const syncs = places.map((place) => { const sync = syncOf(place); return { repo: place.repo, polled: sync?.polled ?? null, problem: sync?.problem ?? '', limited_until: sync?.rate_reset ?? null }; });
    return { pulls, syncs, logins };
  },
});

export const pullRefs = define({
  name: 'pull.refs',
  effect: 'read',
  description: 'What a conversation needs to show references to pull requests, commits and tasks as live chips: every pull request DuckDock keeps for the repositories a project pushes to, open and closed, with its state and checks, and those repositories with their host, the one named origin first. Reads only what DuckDock already keeps; the host is not asked.',
  input: z.object({ project_id: z.string() }),
  run: async ({ project_id }): Promise<PullRefs> => {
    const project = getProject(project_id);
    if (!project) throw new CommandError('not_found', m().taskNeedsProjectAndTitle);
    const found = (await reposOf(project)).sort((a, b) => Number(b.remote === ORIGIN) - Number(a.remote === ORIGIN));
    const repos = [...new Map(found.map((one) => [`${one.site} ${one.repo}`, { host: one.host, site: one.site, repo: one.repo }])).values()];
    return { pulls: pullsIn(repos).map(shownPull), repos };
  },
});

export const pullSetup = define({
  name: 'pull.setup',
  effect: 'read',
  description: 'What a project still needs before its pull requests can be read: a remote on GitHub (the folder, the remotes it has on other hosts, a command that adds a remote for a repository that exists and one that creates the repository with gh and pushes) and access to GitHub (whether DuckDock\'s GitHub app is ready, and for someone whose role may manage DuckDock whether gh is installed, the login it is signed in with and the command that signs it in). No steps means nothing is missing. Nothing changes.',
  input: z.object({ project_id: z.string() }),
  run: async ({ project_id }, actor): Promise<PullSetup> => {
    const project = getProject(project_id);
    if (!project) throw new CommandError('not_found', m().taskNeedsProjectAndTitle);
    return { steps: await pullSetupSteps(project, actor) };
  },
});

export const pullSyncNow = define({
  name: 'pull.sync',
  effect: 'write',
  description: 'Read the pull requests of a project from its code host now instead of waiting for the next minute. Asking again within ten seconds does nothing.',
  input: z.object({ project_id: z.string() }),
  run: async ({ project_id }) => { if (!getProject(project_id)) throw new CommandError('not_found', m().taskNeedsProjectAndTitle); await syncProject(project_id, true); return { ok: true }; },
});

const takeInput = z.object({ project_id: z.string(), id: z.string().describe('The id of the pull request from pull.list') });
export const pullReviewWithAgent = define({
  name: 'pull.review_with_agent',
  effect: 'write',
  description: 'Make and start a task in which an agent that only reads reviews a pull request that has no task yet: it gets the head commit of the pull request in its own working copy and answers with a verdict and findings. Nothing is pushed or written to the pull request.',
  input: takeInput,
  run: (input, actor) => takePull(input, 'review', actor),
});

export const pullFinish = define({
  name: 'pull.finish',
  effect: 'write',
  description: 'Make and start a task in which a coding agent finishes a pull request that has no task yet: it works on the branch of the pull request, and after a person accepts the work DuckDock pushes the commits to that branch; nothing is merged here. A pull request from a fork can be finished only when its author allowed edits from maintainers. watch: true pushes without waiting for the person and then watches the pull request (see pull.watch).',
  input: takeInput.extend({ watch: z.boolean().default(false) }),
  run: (input, actor) => takePull(input, 'finish', actor),
});

function watchWait(pull: PullShown, seenHead: boolean): PullWaiting | null {
  const watch = pull.task_id ? liveWatchOf(pull.task_id) : undefined;
  if (!watch) return null;
  const handed = watchProblems(watch).filter((one) => one.handed);
  if (handed.length) return { kind: 'watch_handed', pull, text: handed.map((one) => m().watchHandedLine(one.title, one.handed, one.tried.join('; '))).join('\n') };
  const green = pull.checks === 'passing' && !pull.threads_open && pull.mergeable !== 'conflicting';
  return green && !seenHead ? { kind: 'ready_to_merge', pull } : null;
}

function waitOf(pull: PullShown, logins: string[], viewer: string, checked: Map<string, string>): PullWaiting | null {
  if (!isLive(pull)) return null;
  if (pull.review_requested.some((login) => logins.includes(login))) return { kind: 'review_requested', pull };
  const task = pull.task_id ? getTask(pull.task_id) : undefined;
  const own = logins.includes(pull.author) || (!!task && (mode() === 'local' || task.author === viewer));
  const head = getPull(pull.id)?.head_sha ?? '';
  if (!own) return null;
  if (pull.task_id && liveWatchOf(pull.task_id)) return watchWait(pull, checked.get(pull.id) === head);
  return pull.checks === 'failing' && checked.get(pull.id) !== head ? { kind: 'checks_failed', pull } : null;
}

export const pullWaiting = define({
  name: 'pull.waiting',
  effect: 'read',
  description: 'The pull requests of a project that wait for you: your review was asked for, the checks of your pull request failed and you have not looked since, a watch handed you a problem (with what it tried), or a watched pull request is green and waits for your merge decision.',
  input: z.object({ project_id: z.string() }),
  run: async ({ project_id }, actor): Promise<PullWaiting[]> => {
    const viewer = viewerOf(actor);
    const logins = loginsOf(viewer);
    const { rows } = await projectPulls(project_id);
    const checked = new Map(seenOf(viewer, rows.map((row) => row.id)).map((seen) => [seen.pull_id, seen.checks_seen]));
    return livesFirst(rows.map(shownPull)).flatMap((pull) => waitOf(pull, logins, viewer, checked) ?? []);
  },
});

export const pullSeenNow = define({
  name: 'pull.seen',
  effect: 'write',
  description: 'Note that you looked at a pull request, so its failed checks stop waiting for you until it changes.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor: Actor) => {
    const row = getPull(id);
    if (!row) throw new CommandError('not_found', m().pullNotFound);
    markSeen(viewerOf(actor), row);
    return { ok: true };
  },
});
