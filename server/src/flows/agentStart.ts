import { overBudget } from '../projects/budget.js';
import { carryFiles } from '../projects/carried.js';
import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { environmentBrief } from '../projects/environments.js';
import { linkedProjects, linkedPrompt } from '../projects/linked.js';
import { picturesIn } from '../platform/files.js';
import { runSkills, skillsPrompt } from '../knowledge/skills.js';
import { skillNames } from '../db/skillNames.js';
import { tmpdir } from 'node:os';
import { runToolParts } from './bridge.js';
import { linkedPages } from '../knowledge/links.shared.js';
import { projectGuides } from './projectGuides.js';
import { proseRulesText } from '../platform/prose.js';
import { attachedPages, memoryBrief, rulePages, type StepContract, type ToolContext } from '../knowledge/memory.js';
import { runtimes } from '../agents/adapters/index.js';
import { type RunSpec } from '../agents/adapters/types.js';
import { addEvent, getAgent, getTask, setTask, startRunRow, RUN_KIND, type Project, type Task } from '../db.js';
import { browserServer } from './browser.js';
import { freePort } from '../platform/net.js';
import { connectionEnv, modelFor, requireConnection } from '../agents/connections.js';
import { dropWorktree, ensureWorktree, markStepStart } from '../platform/git.js';
import { m } from '../platform/i18n.js';
import { extensionRunParts } from './extensionPoints.js';
import { AgentRun, Started, agentSessions } from './agentRun.js';
import { askedOutput, contractBrief, contractOf, promptFor } from './stepBrief.js';
import { runCheck } from './stepPolicy.js';
import { browses, effortOfRun, guardOf, hostsFor, isolationFor, reachBrief, sandboxEnv, toolsFor, withoutToolsOf } from './agentLimits.js';
import { present } from '../platform/present.shared.js';

async function performerOf(run: AgentRun) {
  const { task, at: { stage }, state } = run;
  const agent = getAgent(stage.agent_id);
  if (!agent) throw new Error(m().stageHasNoAgent(stage.name));
  const runtime = runtimes[agent.runtime];
  if (!runtime) throw new Error(m().unknownRuntime(agent.runtime));
  if (!(await runtime.available())) throw new Error(m().runtimeMissing(runtime.label));
  const refusal = overBudget(run.at.project, task);
  if (refusal) throw new Error(refusal);
  const connection = await requireConnection(agent);
  startRunRow({ id: state.runId, kind: run.type.readOnly === true ? RUN_KIND.review : RUN_KIND.work, projectId: task.project_id, taskId: task.id, agent: agent.name, runtime: agent.runtime, connectionId: connection.id });
  return { agent, runtime, connection };
}
const pageIds = z.array(z.string());
function noteCarried(task: Task, { copied, skipped }: { copied: string[]; skipped: string[] }) {
  if (copied.length) addEvent(task.id, 'system', 'dock', m().carried(copied.join(', ')));
  if (skipped.length) addEvent(task.id, 'system', 'dock', m().notCarried(skipped.join(', ')));
}

export async function workplace(project: Project, task: Task): Promise<{ worktree: string; branch: string }> {
  const { worktree, branch, made } = await ensureWorktree(project, task);
  const command = project.prepare_command;
  if (made) noteCarried(task, await carryFiles(project, worktree));
  if (!made || !command) return { worktree, branch };
  setTask(task.id, { activity: m().preparing(command), heartbeat: Date.now() }, false);
  const prepared = await runCheck(command, worktree);
  if (!prepared.ok) {
    await dropWorktree(project, worktree);
    throw new Error(m().prepareFailed(command, prepared.output));
  }
  addEvent(task.id, 'system', 'dock', m().prepared(command));
  return { worktree, branch };
}

async function copyFor(run: AgentRun): Promise<{ worktree: string; branch: string }> {
  const place = await workplace(run.at.project, run.task);
  run.worktree = place.worktree;
  if (run.type.readOnly !== true && !run.part) await markStepStart(place.worktree, run.task.id);
  return place;
}

const roleBrief = (isReview: boolean): string[] => (isReview ? [m().memoryReaderBrief, m().reviewTools] : [m().memoryBrief, m().workTools]);
export const runSystemPrompt = (agentPrompt: string, isReview: boolean, contract: StepContract): string => [agentPrompt, ...roleBrief(isReview), contractBrief(contract), proseRulesText(), m().replyIn].filter(Boolean).join('\n\n');

export async function startAgent(run: AgentRun): Promise<Started> {
  const { task, at: { project, stage }, state: { runId } } = run;
  const inPipeline = !!task.pipeline_id;
  const isReview = run.type.readOnly === true;
  const { agent, runtime, connection } = await performerOf(run);

  const { worktree, branch } = await copyFor(run);
  const fresh = present(getTask(task.id), 'task');
  const sessionKey = run.part ? stage.id : agent.id;
  const session = readJson(fresh.sessions, agentSessions, {})[sessionKey] ?? null;
  const sessionId = session?.id ?? null;
  let prompt = await promptFor(run, fresh, sessionId);
  if (!run.part) setTask(task.id, { worktree, branch, pending_input: '', wake: null, activity: m().startingAgent, ...(inPipeline ? {} : { agent_id: agent.id }) }, false);
  addEvent(task.id, 'system', 'dock', inPipeline ? m().stageStarted(stage.name, agent.name, runtime.label, branch) : m().runStarted(agent.name, runtime.label, branch), { runId });

  const port = browses(agent, stage) ? await freePort() : 0;
  const sandbox = await sandboxEnv(task.id, port);
  const linked = linkedProjects(project);
  const skills = runSkills(project, [...skillNames(agent.skills), ...skillNames(stage.skills), ...skillNames(fresh.skills)], runtime.id === 'claude-code');
  if (skills.length && !sessionId) addEvent(task.id, 'system', 'dock', m().skillsAttached(skills.map((s) => s.name).join(', ')), { runId });
  const ctx: ToolContext = { projectId: project.id, taskId: task.id, author: agent.name, readOnly: isReview, role: isReview ? 'review' : 'work', outcome: run.outcome, skills, linked, output: askedOutput(stage), worktree, contract: contractOf(stage), stepTools: run.type.tools };
  const own = runToolParts(ctx, runtime.ownTools === true);
  run.closeBridge = own.close;
  const pages = [...new Set([...readJson(fresh.pages, pageIds, []), ...linkedPages(fresh.description)])];
  const known = sessionId ? [] : [attachedPages(pages), memoryBrief(project.id, `${fresh.title}\n${fresh.description}`, pages)];
  const runContext = [rulePages(agent.prompt, project.id), ...projectGuides(worktree, agent.name), environmentBrief(project.id), reachBrief(run, port), skillsPrompt(skills), linkedPrompt(linked)];
  const brief = [...known, ...runContext].filter(Boolean).join('\n\n');
  const images = sessionId ? [] : picturesIn(fresh.description);
  if (images.length) prompt = `${prompt}\n\n${m().picturesAttached(images.length)}`;
  const spec: RunSpec = {
    cwd: worktree,
    taskId: task.id,
    connectionId: connection.id,
    native: own.native,
    images,
    prompt: brief ? `${brief}\n\n---\n\n${prompt}` : prompt,
    systemPrompt: runSystemPrompt(agent.prompt, isReview, contractOf(stage)),
    model: modelFor(connection, agent.model),
    ...effortOfRun(agent),
    maxTurns: agent.max_turns,
    sessionId,
    abort: run.state.abort,
    env: { ...(runtime.ownTools ? {} : connectionEnv(connection)), ...sandbox },
    tools: { ...toolsFor(stage), ...own.tools, ...(port ? { playwright: browserServer(task.id, hostsFor(run)) } : {}) },
    guard: guardOf(run),
    ...withoutToolsOf(run),
    ...extensionRunParts(project.id),
    ...isolationFor(run, sandbox.DUCKDOCK_HOME ?? tmpdir()),
  };
  return { agent, sessionKey, session, stream: runtime.start(spec), port, connectionId: connection.id, again: { runtime, spec, ctx } };
}
