import { existsSync } from 'node:fs';
import { MAX_COMMAND_CHARS, MAX_RUN_NAME_CHARS, runShell, type ShellResult } from '../platform/shell.js';
import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { CommandError, define, forbiddenText, mayManage, type Actor } from '../platform/command.js';
import { deleteEnvironment, getEnvironment, getProject, listEnvironments, noteEnvironment, putEnvironment, type Environment } from '../db.js';
import { git } from '../platform/git.js';
import { m } from '../platform/i18n.js';
import { projectSettingsForm } from '../platform/settingPlaces.shared.js';

const REFRESH_TIMEOUT_MS = 1_800_000;
const STATUS_TIMEOUT_MS = 30_000;
const STATUS_TRIES = 20;
const STATUS_WAIT_MS = 3000;
export const WATCH_MS = 60_000;
const MAX_DIR_CHARS = 500;
const MAX_URL_CHARS = 300;
const MAX_SERVED_PROJECTS = 12;
const DETAIL_TAIL = 4000;
const SHORT_COMMIT = 7;

const idList = z.array(z.string());
const commits = z.record(z.string(), z.string());
const idsOf = (raw: string): string[] => readJson(raw, idList, []);
export const projectsOf = (e: Environment): string[] => [e.project_id, ...idsOf(e.serves).filter((id) => id !== e.project_id)];
export const environmentsOf = (projectId: string): Environment[] => listEnvironments().filter((e) => projectsOf(e).includes(projectId));
const dirOf = (e: Environment): string => e.dir || getProject(e.project_id)?.repo_path || '';
const originOf = (url: string): string => { try { return new URL(url).host; } catch { return ''; } };

const sh = (command: string, cwd: string, timeoutMs: number): Promise<ShellResult> => runShell(command, { cwd, timeoutMs, tail: DETAIL_TAIL });
const wait = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });

async function revisions(e: Environment): Promise<string> {
  const out: Record<string, string> = {};
  for (const id of projectsOf(e)) {
    const p = getProject(id);
    if (p) out[id] = (await git(p.repo_path, 'rev-parse', 'HEAD').catch(() => '')).trim().slice(0, SHORT_COMMIT);
  }
  return JSON.stringify(out);
}

const refreshing = new Map<string, Promise<ShellResult>>();
export function refreshEnvironment(id: string): Promise<ShellResult> {
  const running = refreshing.get(id);
  if (running) return running;
  const work = (async (): Promise<ShellResult> => {
    const e = getEnvironment(id);
    if (!e) return { ok: false, output: m().environmentMissing };
    noteEnvironment(id, { state: 'updating' });
    let result = await sh(e.refresh_command, dirOf(e), REFRESH_TIMEOUT_MS);
    for (let tries = 0; result.ok && e.status_command && tries < STATUS_TRIES; tries++) {
      const alive = await sh(e.status_command, dirOf(e), STATUS_TIMEOUT_MS);
      if (alive.ok) break;
      if (tries === STATUS_TRIES - 1) result = { ok: false, output: `${m().environmentSilent(e.status_command)}\n${alive.output}`.trim() };
      else await wait(STATUS_WAIT_MS);
    }
    const now = Date.now();
    noteEnvironment(id, { state: result.ok ? 'up' : 'failed', detail: result.output, checked: now, ...(result.ok ? { updated: now, revisions: await revisions(e) } : {}) });
    return result;
  })().finally(() => refreshing.delete(id));
  refreshing.set(id, work);
  return work;
}

export async function watchEnvironments(): Promise<void> {
  for (const e of listEnvironments()) {
    if (!e.status_command || refreshing.has(e.id) || e.state === 'unknown') continue;
    const alive = await sh(e.status_command, dirOf(e), STATUS_TIMEOUT_MS);
    const state = alive.ok ? 'up' : e.state === 'failed' ? 'failed' : 'down';
    noteEnvironment(e.id, { state, checked: Date.now(), ...(alive.ok ? {} : { detail: alive.output }) }, state === e.state);
  }
}

export interface ShownEnvironment extends Omit<Environment, 'serves' | 'revisions'> { serves: string[]; revisions: Record<string, string> }
export const shownEnvironment = (e: Environment): ShownEnvironment => ({ ...e, serves: idsOf(e.serves), revisions: readJson(e.revisions, commits, {}) });
export function environmentBrief(projectId: string): string {
  const lines = environmentsOf(projectId).map((e) => m().environmentLine(e.name, e.url, m().environmentStates[e.state], shownEnvironment(e).revisions[projectId] ?? ''));
  return lines.length ? `${m().environmentBrief}\n${lines.join('\n')}` : '';
}

const reach = (id: string): Environment => { const e = getEnvironment(id); if (!e) throw new CommandError('not_found', m().environmentMissing); return e; };
const mayRun = (actor: Actor) => { if (actor.kind === 'agent') throw new CommandError('forbidden', forbiddenText()); };

export const environmentSave = define({
  name: 'environment.save',
  lead: 'draft',
  form: () => projectSettingsForm(['environments']),
  effect: 'write',
  description: 'Describe an environment of a project, or change one by id: the commands DuckDock runs to refresh it, to ask whether it is alive and to stop it, and its address. Only a person who manages DuckDock may: the commands run on this machine.',
  input: z.object({
    id: z.string().optional(), project_id: z.string(), name: z.string().trim().min(1).max(MAX_RUN_NAME_CHARS),
    dir: z.string().trim().max(MAX_DIR_CHARS).default(''), refresh_command: z.string().trim().min(1).max(MAX_COMMAND_CHARS),
    status_command: z.string().trim().max(MAX_COMMAND_CHARS).default(''), stop_command: z.string().trim().max(MAX_COMMAND_CHARS).default(''),
    url: z.string().trim().max(MAX_URL_CHARS).default(''), serves: z.array(z.string()).max(MAX_SERVED_PROJECTS).default([]),
  }),
  run: (input, actor) => {
    if (!mayManage(actor)) throw new CommandError('forbidden', forbiddenText());
    if (!getProject(input.project_id)) throw new CommandError('not_found', m().projectMissing);
    const existing = input.id ? reach(input.id) : undefined;
    if (existing && existing.project_id !== input.project_id) throw new CommandError('not_found', m().environmentMissing);
    if (input.dir && !existsSync(input.dir)) throw new CommandError('invalid', m().folderNotFound(input.dir));
    if (input.url && !originOf(input.url)) throw new CommandError('invalid', m().environmentBadUrl);
    const taken = input.url ? listEnvironments().find((e) => e.id !== input.id && !!e.url && originOf(e.url) === originOf(input.url)) : undefined;
    if (taken) throw new CommandError('conflict', m().environmentAddressTaken(taken.name, getProject(taken.project_id)?.name ?? ''));
    const serves = input.serves.filter((id) => id !== input.project_id && !!getProject(id));
    return shownEnvironment(putEnvironment({ ...input, serves: JSON.stringify(serves) }));
  },
});
export const environmentRemove = define({
  name: 'environment.remove',
  effect: 'destructive',
  description: 'Forget an environment. What it runs is not stopped.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', forbiddenText()); deleteEnvironment(reach(id).id); return { ok: true }; },
});
export const environmentRefresh = define({
  name: 'environment.refresh',
  effect: 'write',
  description: 'Bring an environment up to what the main checkouts of its projects hold now. Answers at once; the state of the environment shows how it went.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => { mayRun(actor); void refreshEnvironment(reach(id).id); return { ok: true }; },
});
export const environmentStop = define({
  name: 'environment.stop',
  effect: 'write',
  description: 'Stop an environment with its stop command.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor): Promise<{ ok: boolean }> => {
    mayRun(actor);
    const e = reach(id);
    if (!e.stop_command) throw new CommandError('invalid', m().environmentNoStop);
    const result = await sh(e.stop_command, dirOf(e), REFRESH_TIMEOUT_MS);
    noteEnvironment(e.id, { state: result.ok ? 'down' : 'failed', detail: result.output, checked: Date.now() });
    return { ok: result.ok };
  },
});
