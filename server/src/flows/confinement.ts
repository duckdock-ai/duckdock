import { mkdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { agentEnv, hostEnv } from '../agents/adapters/hostEnv.js';
import { startProxy, type HostCheck } from '../agents/adapters/duckdock/proxy.js';
import { confined, SandboxMissing, sandboxReady } from '../agents/adapters/duckdock/sandbox.js';
import { proxyEnv } from '../agents/adapters/duckdock/shellTool.js';
import { NETWORK_ASK, madeNames, throughPlace, type Isolation, type RunsAt, type RunSpec } from '../agents/adapters/types.js';
import { CommandError } from '../platform/command.js';
import type { Launch } from '../processes/processes.js';
import { getTask, openAsksOfTask, taskProcesses, type Project } from '../db.js';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { m } from '../platform/i18n.js';
import { SHELL } from '../platform/shell.js';
import { allowedHosts } from '../projects/hosts.js';
import { confineLanguageServers } from '../models/codeGraph.js';
import { guard, isolated, isolationOf, localReachOf, toolCacheEnv } from './policy.js';
import { decide, type Decision, type Scoped } from './permissions.js';
import { noteUnasked, openAsk, personKey } from './asks.js';

export interface Confinement { isolation: Isolation; check: HostCheck; ports: () => number[]; env: Record<string, string>; taskId?: string | null }
export interface Prepared { file: string; args: string[]; env: Record<string, string>; close(): void; refused(): string[] }
export interface PrepareFor { confinement: Confinement | null; scratch: string; env: Record<string, string>; filtered: boolean; cwd: string; at?: RunsAt | undefined }

const nothingToClose = (): void => undefined;
const nothingRefused = (): string[] => [];
const portOf = (url: string): number[] => { const port = Number(URL.parse(url)?.port); return port > 0 ? [port] : []; };

function atPlace(how: PrepareFor, prepared: Prepared): Prepared {
  const env = { ...prepared.env, ...how.at?.env };
  const program = throughPlace(how.at, prepared, { interactive: false, env: madeNames(env), cwd: how.cwd });
  return { ...prepared, env, file: program.file, args: program.args };
}

async function sandboxed(command: string, how: PrepareFor): Promise<Prepared> {
  const env = how.filtered || how.confinement ? agentEnv(how.env) : { ...hostEnv(), ...how.env };
  if (!how.confinement) return { file: SHELL, args: ['-c', command], env, close: nothingToClose, refused: nothingRefused };
  if (!sandboxReady()) throw new SandboxMissing();
  mkdirSync(how.scratch, { recursive: true });
  const proxy = await startProxy(how.confinement.check, undefined, { privates: true });
  const isolation = { ...how.confinement.isolation, read: [...how.confinement.isolation.read, how.scratch], write: [...how.confinement.isolation.write, how.scratch] };
  const wrapped = confined(command, isolation, 'local', [...portOf(proxy.url), ...how.confinement.ports()]);
  return { file: wrapped.file, args: wrapped.args, env: { ...env, ...how.confinement.env, TMPDIR: how.scratch, ...proxyEnv(proxy.url) }, close: () => proxy.close(), refused: () => proxy.refused() };
}

export const preparedCommand = async (command: string, how: PrepareFor): Promise<Prepared> => atPlace(how, await sandboxed(command, how));

export const runningPorts = (taskId: string | null) => (): number[] => (taskId ? taskProcesses(taskId).filter((p) => p.state === 'running' && p.port).map((p) => p.port ?? 0) : []);
export const CHECK_SCRATCH = join(tmpdir(), 'duckdock-sandbox-check');

const HOST_KIND = 'host';
const checking = new Map<string, AbortController>();
export function whileChecking(taskId: string | null | undefined): { signal: AbortSignal | undefined; end(): void } {
  if (!taskId) return { signal: undefined, end: nothingToClose };
  const parked = new AbortController();
  checking.set(taskId, parked);
  return { signal: parked.signal, end: () => { if (checking.get(taskId) === parked) checking.delete(taskId); } };
}
export const hostAsksOf = (taskId: string | null | undefined): string[] => (taskId ? openAsksOfTask(taskId).filter((ask) => ask.kind === HOST_KIND).map((ask) => ask.id) : []);

interface StepTask { id: string; branch: string | null }
interface Reaching { project: Project; folder: string; task: StepTask | null; scoped: Scoped; noted: Set<string> }
function ranUnasked(at: Reaching, subject: string, decision: Extract<Decision, { effect: 'allow' }>): void {
  if (!decision.rule || !at.task || at.noted.has(subject)) return;
  at.noted.add(subject);
  noteUnasked({ kind: HOST_KIND, asker: 'task', subject, input: { host: subject }, risk: decision.rule.risk, place: at.folder, project_id: at.project.id, task_id: at.task.id, agent: m().dockStepAsker, person: at.scoped.person, patterns: null }, decision.rule);
}
function askedForStep(at: Reaching, subject: string, decision: Extract<Decision, { effect: 'ask' }>): void {
  if (!at.task) return;
  openAsk({ kind: HOST_KIND, asker: 'task', subject, risk: decision.risk, place: at.folder, project_id: at.project.id, task_id: at.task.id, agent: m().dockStepAsker, person: at.scoped.person, patterns: decision.patterns, cause_rule_id: decision.rule });
  checking.get(at.task.id)?.abort();
}
function stepReach(at: Reaching, guarded: Parameters<typeof guard>[0]): HostCheck {
  return async (host) => {
    const own = guard(guarded, NETWORK_ASK, { host });
    if (own.allow || !own.host) return own;
    const decision = decide({ kind: HOST_KIND, subject: own.host, where: { folder: at.folder, boxed: true }, scoped: at.scoped });
    if (decision.effect === 'deny') return { allow: false, reason: decision.reason };
    if (decision.effect === 'allow') { ranUnasked(at, own.host, decision); return { allow: true }; }
    askedForStep(at, own.host, decision);
    return own;
  };
}

export function folderConfinement(project: Project, folder: string, task: StepTask | null): Confinement | null {
  if (!isolated(project)) return null;
  const hosts = allowedHosts(project);
  const ports = runningPorts(task?.id ?? null);
  const isolation = isolationOf({ worktree: folder, repo: project.repo_path, home: DUCKDOCK_HOME, scratch: CHECK_SCRATCH, readOnly: false, user: homedir(), runtime: [], branch: task?.branch ?? null, local: localReachOf(hosts) });
  const person = personKey(task ? getTask(task.id)?.author : null);
  const scoped: Scoped = { project: project.id, person, step: '', agent: '', task: task?.id ?? '', session: '' };
  const check = stepReach({ project, folder, task, scoped, noted: new Set() }, { cwd: folder, readOnly: false, hosts, localPorts: ports });
  return { isolation, ports, env: toolCacheEnv(DUCKDOCK_HOME, project.repo_path), check, taskId: task?.id ?? null };
}

const SHELL_TOOL = 'Bash';
export interface RunLaunchFrom { readOnly: boolean; guard: RunSpec['guard']; isolation?: Isolation | undefined; env: Record<string, string>; ports: () => number[]; cwd: string; at?: RunsAt | undefined }
export function runLaunch(from: RunLaunchFrom): Launch {
  return async (command, port, output) => {
    if (from.readOnly) throw new CommandError('forbidden', m().processReadOnly);
    const verdict = await from.guard(SHELL_TOOL, { command }, true);
    if (!verdict.allow) throw new CommandError('forbidden', verdict.reason ?? m().deniedByPolicy);
    const confinement = from.isolation ? { isolation: { ...from.isolation, read: [...from.isolation.read, output] }, check: async (host: string) => from.guard(NETWORK_ASK, { host }, false), ports: () => [port, ...from.ports()], env: {} } : null;
    return preparedCommand(command, { confinement, scratch: from.env.DUCKDOCK_HOME ?? CHECK_SCRATCH, env: from.env, filtered: true, cwd: from.cwd, at: from.at });
  };
}

confineLanguageServers((project, folder, task) => folderConfinement(project, folder, task)?.isolation ?? null);
