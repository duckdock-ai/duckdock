import { effortOf } from '../platform/effort.shared.js';
import { INTERNET_OFF } from '../agents/internet.shared.js';
import { DUCKDOCK_TOOL } from '../platform/toolServer.js';
import { toolAllowed } from './extensionPoints.js';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { type GuardVerdict, type RunSpec } from '../agents/adapters/types.js';
import { addEvent, getAgent, type Agent, type Stage } from '../db.js';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { freePort } from '../platform/net.js';
import { m } from '../platform/i18n.js';
import { allowedHosts, fileWriters, guard, isolated, isolationOf } from './policy.js';
import { sharedTools } from '../agents/toolservers.js';
import { AgentRun } from './agentRun.js';

export async function sandboxEnv(taskId: string, port: number): Promise<Record<string, string>> {
  return { DUCKDOCK_HOME: join(tmpdir(), `duckdock-sandbox-${taskId}`), ...(port ? { PORT: String(port), DUCKDOCK_WEB_PORT: String(port), DUCKDOCK_PORT: String(await freePort()) } : {}) };
}

const onlyReads = (stage: Stage) => stage.limits?.files === 'read' || getAgent(stage.agent_id)?.read_only === 1;
export const readsOnly = (run: AgentRun) => run.type.readOnly === true || onlyReads(run.at.stage);
const offline = (stage: Stage) => stage.limits?.network === 'local' || getAgent(stage.agent_id)?.internet === INTERNET_OFF;
const isolatedByStep = (stage: Stage) => offline(stage) || onlyReads(stage);
const localOnly = (run: AgentRun) => offline(run.at.stage);
export function hostsFor(run: AgentRun): string[] | null {
  if (localOnly(run)) return [];
  return isolated(run.at.project) ? allowedHosts(run.at.project) : null;
}
export function effortOfRun(agent: Pick<Agent, 'effort'>): Pick<RunSpec, 'effort'> {
  const effort = effortOf(agent.effort);
  return effort ? { effort } : {};
}
export function reachBrief(run: AgentRun, port: number): string {
  const reach = hostsFor(run);
  return [reach ? m().internetBrief(reach) : '', port ? m().browserBrief(port) : ''].filter(Boolean).join('\n\n');
}
export const browses = (agent: Pick<Agent, 'browser'>, stage: Stage) => !!agent.browser && stage.limits?.browser !== 'off';
export function toolsFor(stage: Stage): ReturnType<typeof sharedTools> {
  const all = sharedTools();
  const allowed = stage.limits?.tools;
  return allowed ? Object.fromEntries(Object.entries(all).filter(([slug]) => allowed.includes(slug))) : all;
}

export const withoutToolsOf = (run: AgentRun): Pick<RunSpec, 'withoutTools'> => (readsOnly(run) ? { withoutTools: fileWriters() } : {});

export function guardOf(run: AgentRun): RunSpec['guard'] {
  const { task, state: { runId }, worktree } = run;
  const at = { cwd: worktree, readOnly: readsOnly(run), hosts: hostsFor(run) };
  const agent = run.at.stage.name;
  const repeats = repeatGuard((tool, times) => addEvent(task.id, 'guardrail', 'dock', m().repeatNote(tool, times), { runId, detail: JSON.stringify({ tool, agent, repeat: times }) }));
  const told = (tool: string, v: GuardVerdict) => { if (!v.allow) addEvent(task.id, 'guardrail', 'dock', `${tool}: ${v.reason}`, { runId, detail: JSON.stringify({ tool, agent, reason: v.reason }) }); return v; };
  return async (tool, toolInput, counted) => {
    const own = (counted ? repeats.check(tool, toolInput) : null) ?? guard(at, tool, toolInput);
    if (!own.allow || !counted) return told(tool, own);
    return told(tool, await toolAllowed({ tool: tool.replace(DUCKDOCK_TOOL, ''), input: toolInput, agent, who: 'task', project_id: task.project_id, task_id: task.id }));
  };
}

export function isolationFor(run: AgentRun, scratch: string): Pick<RunSpec, 'isolation'> {
  const { project } = run.at;
  if (!isolated(project) && !isolatedByStep(run.at.stage)) return {};
  return { isolation: isolationOf({ worktree: run.worktree, repo: project.repo_path, home: DUCKDOCK_HOME, scratch, readOnly: readsOnly(run) }) };
}
const REPEAT_NOTE = 5;
const REPEAT_LIMIT = 20;
const CHANGES_STATE = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
function repeatGuard(note: (tool: string, times: number) => void) {
  const seen = new Map<string, number>();
  return {
    check(tool: string, input: Record<string, unknown>): GuardVerdict | undefined {
      if (CHANGES_STATE.has(tool)) { seen.clear(); return undefined; }
      const key = `${tool} ${JSON.stringify(input)}`;
      const times = (seen.get(key) ?? 0) + 1;
      seen.set(key, times);
      if (times === REPEAT_NOTE) note(tool, times);
      return times >= REPEAT_LIMIT ? { allow: false, reason: m().denyRepeat(times) } : undefined;
    },
  };
}
