import { readJson } from '../platform/stored.js';
import { linkedProjects } from '../projects/linked.js';
import { taskSkills } from '../knowledge/skills.js';
import { skillNames } from '../db/skillNames.js';
import { runToolParts } from './bridge.js';
import { emptyOutcome } from './runtools.js';
import { type ToolContext } from '../knowledge/memory.js';
import { runtimes } from '../agents/adapters/index.js';
import { trustsRepoSettings } from '../agents/adapters/projectRules.js';
import { repoSettingsNow } from './repoSettings.js';
import { handleAgentEvent, noAgentEvents, type AgentEventHandlers, type RunSpec } from '../agents/adapters/types.js';
import { existsSync } from 'node:fs';
import { getConnection, getProject, markRunReviewable, reviewableRun, getTask, listAgents } from '../db.js';
import { connectionEnv, modelFor } from '../agents/connections.js';
import { servedHere, weighedOf } from '../agents/prices.js';
import { m } from '../platform/i18n.js';
import { when } from '../platform/lifecycle.js';
import { Again, AgentRun, Started, agentSessions } from './agentRun.js';
import { readsOnly } from './agentLimits.js';
import { serviceRun, type RunRole } from '../settings/config.js';

interface Reviewable extends Again { sessionId: string; connectionId: string }
const reviewable = new Map<string, Reviewable>();
function recalled(taskId: string): Reviewable | null {
  const task = getTask(taskId);
  const project = task ? getProject(task.project_id) : undefined;
  const last = reviewableRun(taskId);
  if (!task || !project || !last || !task.worktree || !existsSync(task.worktree)) return null;
  const sessions = readJson(task.sessions, agentSessions, {});
  const agent = listAgents().find((known) => known.name === last.agent_name && sessions[known.id]);
  const session = agent ? sessions[agent.id] : undefined;
  const runtime = runtimes[last.runtime];
  if (!agent || !session || !runtime?.forks) return null;
  const connection = getConnection(last.connection_id);
  const { skills } = taskSkills(project, [...skillNames(agent.skills), ...skillNames(task.skills)], runtime.id === 'claude-code');
  const ctx: ToolContext = { projectId: project.id, taskId, author: agent.name, readOnly: false, role: 'work', outcome: emptyOutcome(), skills, linked: linkedProjects(project) };
  const spec: RunSpec = {
    cwd: task.worktree, prompt: '', systemPrompt: [agent.prompt, m().memoryBrief, m().workTools, m().replyIn].filter(Boolean).join('\n\n'), model: modelFor(connection, agent.model), maxTurns: agent.max_turns,
    sessionId: session.id, abort: new AbortController(), env: connectionEnv(connection), tools: {}, repoSettings: trustsRepoSettings(project), guard: () => ({ allow: false, reason: m().deniedByPolicy }),
  };
  return { runtime, spec, ctx, sessionId: session.id, connectionId: connection?.id ?? '' };
}
const reviewOf = (taskId: string): Reviewable | null => reviewable.get(taskId) ?? recalled(taskId);
export const reviewableOf = (taskId: string): Pick<Reviewable, 'connectionId'> & { runtime: string } | null => { const kept = reviewOf(taskId); return kept ? { connectionId: kept.connectionId, runtime: kept.runtime.id } : null; };

when('runOver', ({ taskId, how }) => { if (how === 'deleted') reviewable.delete(taskId); });

export function remember(run: AgentRun, started: Started) {
  if (readsOnly(run) || !started.again.runtime.forks || !started.session) return;
  reviewable.set(run.task.id, { ...started.again, sessionId: started.session.id, connectionId: started.connectionId });
  markRunReviewable(run.state.runId);
}
interface Reviewing { told: Reviewed }
const onReviewEvent: AgentEventHandlers<Reviewing> = {
  ...noAgentEvents,
  pulse: (ev, { told }) => { told.tokens_in = ev.pulse.input; told.tokens_out = ev.pulse.tokens; told.cache_read = ev.pulse.cacheRead ?? 0; told.cache_write = ev.pulse.cacheWrite ?? 0; told.cache_write_hour = ev.pulse.cacheWriteHour ?? 0; },
  finished: (ev, { told }) => { told.ok = ev.ok; },
};

export interface Reviewed { saved: string[]; ok: boolean; model: string; tokens_in: number; tokens_out: number; cache_read: number; cache_write: number; cache_write_hour: number; weighted: number }
export async function forkedReview(taskId: string, prompt: string, allowed: (tool: string) => boolean, role: RunRole): Promise<Reviewed | null> {
  const kept = reviewOf(taskId);
  if (!kept) return null;
  const outcome = emptyOutcome();
  const own = runToolParts({ ...kept.ctx, outcome }, kept.runtime.ownTools === true);
  const told: Reviewed = { saved: outcome.saved, ok: false, model: kept.spec.model, tokens_in: 0, tokens_out: 0, cache_read: 0, cache_write: 0, cache_write_hour: 0, weighted: 0 };
  const guard: RunSpec['guard'] = (tool) => (allowed(tool) ? { allow: true } : { allow: false, reason: m().deniedByPolicy });
  try {
    const model = serviceRun(role, { model: kept.spec.model, connectionId: kept.connectionId }).model;
    told.model = model;
    const project = getProject(kept.ctx.projectId);
    const repoSettings = project ? await repoSettingsNow(project, kept.spec.cwd) : false;
    for await (const ev of kept.runtime.start({ ...kept.spec, repoSettings, model, prompt, images: [], sessionId: kept.sessionId, fork: true, abort: new AbortController(), tools: { ...kept.spec.tools, ...own.tools }, native: own.native, guard })) {
      handleAgentEvent(onReviewEvent, ev, { told });
    }
  } finally { own.close(); }
  const connection = getConnection(kept.connectionId);
  told.weighted = weighedOf(told.model, told, !!connection && servedHere(connection));
  return told;
}
