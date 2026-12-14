import { statSync } from 'node:fs';
import { sep } from 'node:path';
import { z } from 'zod';
import { runtimes } from '../agents/adapters/index.js';
import { real } from '../agents/adapters/duckdock/scope.js';
import { createHereSession, getConnection, getHereSession, getProject, hereLinesOf, lastHereSession, listProjects, setHereSession, HERE_MODES, type HereSession, type Project } from '../db.js';
import { CommandError, define, mayManage, run, type Actor } from '../platform/command.js';
import { announce } from '../platform/bus.js';
import { m } from '../platform/i18n.js';
import { runProgram } from '../platform/shell.js';
import { projectCreate } from '../admin/projectSetup.js';
import { runCheck } from '../flows/stepPolicy.js';
import { isolated, sandboxRefusal } from '../flows/policy.js';
import { connectionEnv } from '../agents/connections.js';
import { taskCreate } from '../tasks/taskCommands.js';
import { ASK_ANSWERS, type HereNow, type HereSessionShown } from './here.shared.js';
import { digestOf } from './digest.js';
import { hereAgent, sayLine, shownLine, startHereTurn } from './hereRun.js';
import { askOf, cutTurn, enqueue, isBusy, liveOf, queueOf, returnQueue, settleAsk } from './hereState.js';

const SHOWN_LINES = 200;
const GIT_MS = 15_000;
const DIFF_CHARS = 60_000;
const OUTPUT_TAIL = 4000;
const GUARDED_RUNTIMES = new Set(['claude-code', 'duckdock']);

function person(actor: Actor): void {
  if (actor.kind !== 'operator' || !mayManage(actor)) throw new CommandError('forbidden', m().here.onlyManager);
}
function sessionOf(id: string): HereSession {
  const session = getHereSession(id);
  if (!session) throw new CommandError('not_found', m().here.noSession);
  return session;
}

function shown(session: HereSession): HereSessionShown {
  const project = getProject(session.project_id);
  const agent = hereAgent(session);
  return {
    id: session.id, project_id: session.project_id, project: project?.name ?? '', folder: session.folder, agent: agent?.name ?? '', runtime: session.runtime,
    connection: getConnection(session.connection_id)?.name ?? '', model: session.model || agent?.model || '', mode: session.mode, approvals: GUARDED_RUNTIMES.has(session.runtime),
    title: session.title, tokens: session.tokens_in + session.tokens_out,
  };
}
export const hereNow = (session: HereSession): HereNow => ({
  session: shown(session), lines: hereLinesOf(session.id).slice(-SHOWN_LINES).map(shownLine), busy: isBusy(session.id), queued: queueOf(session.id), ask: askOf(session.id), live: liveOf(session.id),
});

const inside = (folder: string, path: string) => path === folder || path.startsWith(`${folder}${sep}`);
function folderOf(raw: string): string {
  const folder = real(raw);
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new CommandError('invalid', m().here.noFolder(raw));
  return folder;
}
const closestProject = (folder: string): Project | undefined => listProjects().filter((p) => p.repo_path && inside(real(p.repo_path), folder)).sort((a, b) => b.repo_path.length - a.repo_path.length)[0];
async function projectFor(folder: string, actor: Actor): Promise<Project> {
  const closest = closestProject(folder);
  if (closest) return closest;
  const top = await runProgram('git', ['-C', folder, 'rev-parse', '--show-toplevel'], { cwd: folder, timeoutMs: GIT_MS, tail: OUTPUT_TAIL });
  return run(projectCreate, { repo_path: top.ok ? top.output.trim() : folder }, actor);
}

function shutFor(project: Project | undefined, folder: string, runtimeId: string, connectionId: string | null): void {
  const runtime = runtimes[runtimeId];
  if (!runtime || (project && !isolated(project))) return;
  const shut = sandboxRefusal(runtime, folder, connectionEnv(getConnection(connectionId)));
  if (shut) throw new CommandError('conflict', shut);
}

export const hereOpen = define({
  name: 'here.open',
  effect: 'write',
  lead: 'never',
  description: 'Open a session where one agent works directly in a folder on this machine, in place, without a working copy. The project whose folder holds it is used, or one is created for the git repository there or for the plain folder. `continue` takes the last session of that folder.',
  input: z.object({ folder: z.string().min(1), continue: z.boolean().default(false), runtime: z.string().optional(), model: z.string().optional() }),
  run: async (input, actor): Promise<HereNow> => {
    person(actor);
    const folder = folderOf(input.folder);
    const last = input.continue ? lastHereSession(folder) : undefined;
    if (last) return hereNow(last);
    const agent = hereAgent({ agent_id: '' });
    if (!agent) throw new CommandError('conflict', m().here.noAgent);
    const runtime = input.runtime ?? agent.runtime;
    if (!runtimes[runtime]) throw new CommandError('invalid', m().unknownRuntime(runtime));
    const connectionId = runtime === agent.runtime ? agent.connection_id : null;
    shutFor(closestProject(folder), folder, runtime, connectionId);
    const project = await projectFor(folder, actor);
    return hereNow(createHereSession({ project_id: project.id, folder, agent_id: agent.id, runtime, connection_id: connectionId, model: input.model ?? '', mode: 'ask' }));
  },
});

export const hereGet = define({
  name: 'here.get', effect: 'read', lead: 'never',
  description: 'A session in a folder: its settings, the last lines, whether the agent works, the waiting messages and an open question.',
  input: z.object({ id: z.string() }),
  run: (input, actor): HereNow => { person(actor); return hereNow(sessionOf(input.id)); },
});

export const hereSend = define({
  name: 'here.send', effect: 'write', lead: 'never',
  description: 'Send a message to the agent of a folder session. While it works the message waits; `now` puts it first and interrupts the turn.',
  input: z.object({ id: z.string(), text: z.string().trim().min(1), now: z.boolean().default(false) }),
  run: (input, actor) => {
    person(actor);
    const session = sessionOf(input.id);
    if (isBusy(session.id)) {
      enqueue(session.id, input.text, input.now);
      if (input.now) cutTurn(session.id, 'now');
      return { queued: true };
    }
    const agent = hereAgent(session);
    if (!agent) throw new CommandError('conflict', m().here.noAgent);
    if (!session.title) setHereSession(session.id, { title: input.text.split('\n')[0]?.slice(0, SHOWN_LINES) ?? '' });
    void startHereTurn({ session, text: input.text, actor, agent, readOnly: false, keepSession: true, said: 'agent' });
    return { queued: false };
  },
});

export const hereStop = define({
  name: 'here.stop', effect: 'write', lead: 'never',
  description: 'Stop the turn of a folder session; the waiting messages come back to the person.',
  input: z.object({ id: z.string() }),
  run: (input, actor) => { person(actor); const returned = returnQueue(input.id); return { stopped: cutTurn(input.id, 'stop'), returned }; },
});

export const hereAnswer = define({
  name: 'here.answer', effect: 'write', lead: 'never',
  description: 'Answer the open question of a folder session: an edit or a command to approve (once, always, deny), or a host (once, project, deny). `note` goes to the agent with a refusal.',
  input: z.object({ id: z.string(), ask_id: z.string(), answer: z.enum(['once', 'always', 'project', 'deny']), note: z.string().default('') }),
  run: (input, actor) => {
    person(actor);
    const ask = askOf(input.id);
    if (!ask || ask.id !== input.ask_id) throw new CommandError('conflict', m().here.noQuestion);
    if (!ASK_ANSWERS[ask.kind].includes(input.answer)) throw new CommandError('invalid', m().here.badAnswer);
    return { ok: settleAsk(input.id, { answer: input.answer, note: input.note }, input.ask_id) };
  },
});

export const hereSet = define({
  name: 'here.set', effect: 'write', lead: 'never',
  description: 'Change a folder session for its next turn: the approval mode (ask, edits, all), the runtime, the model or the connection. A new runtime or connection starts a new conversation with the agent.',
  input: z.object({ id: z.string(), mode: z.enum(HERE_MODES).optional(), runtime: z.string().optional(), model: z.string().optional(), connection_id: z.string().nullish() }),
  run: (input, actor): HereNow => {
    person(actor);
    const session = sessionOf(input.id);
    if (input.runtime !== undefined && !runtimes[input.runtime]) throw new CommandError('invalid', m().unknownRuntime(input.runtime));
    if (input.connection_id && !getConnection(input.connection_id)) throw new CommandError('not_found', m().here.noConnection);
    const moved = (input.runtime !== undefined && input.runtime !== session.runtime) || (input.connection_id !== undefined && input.connection_id !== session.connection_id);
    if (moved) shutFor(getProject(session.project_id), session.folder, input.runtime ?? session.runtime, input.connection_id !== undefined ? input.connection_id : input.runtime && input.runtime !== session.runtime ? null : session.connection_id);
    setHereSession(session.id, {
      ...(input.mode ? { mode: input.mode } : {}), ...(input.model !== undefined ? { model: input.model } : {}), ...(input.runtime ? { runtime: input.runtime } : {}),
      ...(input.connection_id !== undefined ? { connection_id: input.connection_id } : input.runtime && input.runtime !== session.runtime ? { connection_id: null } : {}),
      ...(moved ? { session_id: null } : {}),
    });
    announce({ type: 'here_session', session_id: session.id });
    return hereNow(sessionOf(session.id));
  },
});

export const hereTask = define({
  name: 'here.task', effect: 'write', lead: 'never',
  description: 'Hand the conversation of a folder session (or the given request) to a board task that runs in its own copy; the description carries a digest of the conversation.',
  input: z.object({ id: z.string(), text: z.string().default('') }),
  run: (input, actor) => {
    person(actor);
    const session = sessionOf(input.id);
    const { title, description } = digestOf(hereLinesOf(session.id), session.folder, input.text);
    const task = run(taskCreate, { project_id: session.project_id, title, description, start: true }, actor);
    sayLine(session.id, 'system', m().here.taskMade(task.id, task.title));
    return task;
  },
});

export const hereCheck = define({
  name: 'here.check', effect: 'write', lead: 'never',
  description: 'Run the project check command in the folder of a session and show its result in the session.',
  input: z.object({ id: z.string() }),
  run: async (input, actor) => {
    person(actor);
    const session = sessionOf(input.id);
    const command = getProject(session.project_id)?.check_command ?? '';
    if (!command) throw new CommandError('invalid', m().here.noCheck);
    const line = sayLine(session.id, 'step', 'check', JSON.stringify({ name: 'check', input: { command }, ok: null, output: '' }));
    const result = await runCheck(command, session.folder);
    const output = result.output.slice(-OUTPUT_TAIL);
    announce({ type: 'here_step', session_id: session.id, line: line.id, ok: result.ok, output });
    return { ok: result.ok, output };
  },
});

async function diffOf(folder: string): Promise<string> {
  const shell = (args: string[]) => runProgram('git', ['-C', folder, ...args], { cwd: folder, timeoutMs: GIT_MS, tail: DIFF_CHARS });
  const [diff, untracked] = await Promise.all([shell(['diff', 'HEAD']), shell(['ls-files', '--others', '--exclude-standard'])]);
  if (!diff.ok) throw new CommandError('invalid', m().here.notGit);
  const fresh = untracked.output.trim();
  return [diff.output.trim(), fresh ? `${m().here.untracked}\n${fresh}` : ''].filter(Boolean).join('\n\n');
}

export const hereReview = define({
  name: 'here.review', effect: 'write', lead: 'never',
  description: 'Ask the read-only reviewer agent to review the uncommitted change in the folder of a session; its findings appear in the session.',
  input: z.object({ id: z.string() }),
  run: async (input, actor) => {
    person(actor);
    const session = sessionOf(input.id);
    if (isBusy(session.id)) throw new CommandError('conflict', m().here.busy);
    const reviewer = hereAgent({ agent_id: '' }, true);
    if (!reviewer) throw new CommandError('conflict', m().here.noReviewer);
    const diff = await diffOf(session.folder);
    if (!diff) throw new CommandError('invalid', m().here.nothingToReview);
    sayLine(session.id, 'system', m().here.reviewing(reviewer.name));
    void startHereTurn({ session, text: m().here.reviewAsk(diff), actor, agent: reviewer, readOnly: true, keepSession: false, said: 'review' });
    return { ok: true };
  },
});
