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
import { existsSync } from 'node:fs';
import { runToolParts, runToolsOf } from './bridge.js';
import { DUCKDOCK_SERVER } from '../platform/toolServer.js';
import { linkedPages } from '../knowledge/links.shared.js';
import { projectGuides } from './projectGuides.js';
import { proseRulesText } from '../platform/prose.js';
import { refreshDocuments } from '../knowledge/documents.js';
import { knowledgeNear } from '../knowledge/nearFiles.js';
import { taskFamilyRefs } from '../knowledge/history.js';
import { attachedPages, memoryBriefFor, rulePages, standardsBrief, type StepContract, type ToolContext } from '../knowledge/memory.js';
import { runtimes } from '../agents/adapters/index.js';
import { cutRules, trustsRepoSettings } from '../agents/adapters/projectRules.js';
import { type AgentRuntime, type RunSpec } from '../agents/adapters/types.js';
import { contractRefusal } from '../agents/adapters/contract.js';
import { addEvent, getAgent, getTask, inputLeft, setRunPrompt, setTask, startRunRow, taskReport, RUN_KIND, type Project, type Task } from '../db.js';
import { browserServer } from './browser.js';
import { freePort } from '../platform/net.js';
import { connectionEnv, placeAgent } from '../agents/connections.js';
import { refuseShutPlace } from './policy.js';
import { dropWorktree, markStepStart } from '../platform/git.js';
import { openPlace, placeFor, placeRefusal } from '../places/places.js';
import type { Opened } from '../places/place.js';
import { m } from '../platform/i18n.js';
import { extensionRunParts } from './extensionPoints.js';
import { AgentRun, Started, agentSessions, takeSteered } from './agentRun.js';
import { askedOutput, contractBrief, contractOf, promptFor } from './stepBrief.js';
import { noteNeeded } from './handoff.js';
import { CHECK_TIMEOUT_MS, policyOf, runCheck } from './stepPolicy.js';
import { folderConfinement, runLaunch } from './confinement.js';
import { afterOf, browses, effortOfRun, guardOf, hostsFor, isolationFor, needsOf, runPorts, reachBrief, readsOnly, runIsolated, sandboxEnv, personWaits, subagentBrief, toolsFor, withoutToolsOf } from './agentLimits.js';
import { present } from '../platform/present.shared.js';

async function performerOf(run: AgentRun) {
  const { task, at: { stage }, state } = run;
  const agent = getAgent(stage.agent_id);
  if (!agent) throw new Error(m().stageHasNoAgent(stage.name));
  const refusal = overBudget(run.at.project, task);
  if (refusal) throw new Error(refusal);
  const { connection, runtime: runtimeId, model } = await placeAgent(agent);
  const runtime = runtimes[runtimeId];
  if (!runtime) throw new Error(m().unknownRuntime(runtimeId));
  const place = placeFor(task, stage, agent, run.at.project);
  const refused = contractRefusal(runtime, needsOf(run)) ?? placeRefusal(place, needsOf(run)) ?? await runtime.refusal?.(connection.id, model);
  if (refused) throw new Error(refused);
  run.place = await openPlace(place);
  run.spend.ranOn(model);
  startRunRow({ id: state.runId, kind: run.type.readOnly === true ? RUN_KIND.review : RUN_KIND.work, projectId: task.project_id, taskId: task.id, agent: agent.name, runtime: runtimeId, model, connectionId: connection.id });
  return { agent, runtime, connection, model };
}
const pageIds = z.array(z.string());
function noteCarried(task: Task, { copied, skipped }: { copied: string[]; skipped: string[] }) {
  if (copied.length) addEvent(task.id, 'system', 'dock', m().carried(copied.join(', ')));
  if (skipped.length) addEvent(task.id, 'system', 'dock', m().notCarried(skipped.join(', ')));
}

export async function workplace(project: Project, task: Task, opened: Opened): Promise<{ worktree: string; branch: string }> {
  const { worktree, branch, made } = await opened.workspace.prepare(project, task);
  if (!task.placed_on) setTask(task.id, { placed_on: opened.place.id }, false);
  const command = project.prepare_command;
  if (made) noteCarried(task, await carryFiles(project, worktree));
  if (!made || !command) return { worktree, branch };
  setTask(task.id, { activity: m().preparing(command), heartbeat: Date.now() }, false);
  const prepared = await runCheck(command, worktree, folderConfinement(project, worktree, { id: task.id, branch }), CHECK_TIMEOUT_MS, opened.prefix);
  if (!prepared.ok) {
    await dropWorktree(project, worktree);
    throw new Error(m().prepareFailed(command, prepared.output));
  }
  addEvent(task.id, 'system', 'dock', m().prepared(command));
  return { worktree, branch };
}

const readsInPlace = (run: AgentRun): boolean => readsOnly(run) && run.type.readOnly !== true && !run.task.branch && !(run.task.worktree && existsSync(run.task.worktree));

async function copyFor(run: AgentRun): Promise<{ worktree: string; branch: string | null }> {
  if (readsInPlace(run)) {
    run.worktree = run.at.project.repo_path;
    run.inPlace = true;
    return { worktree: run.worktree, branch: null };
  }
  const place = await workplace(run.at.project, run.task, present(run.place, 'place of the run'));
  run.worktree = place.worktree;
  if (run.type.readOnly !== true) await markStepStart(place.worktree, run.task.id);
  return place;
}

const copyFields = (worktree: string, branch: string | null) => (branch ? { worktree, branch } : {});
function startedLine(run: AgentRun, agent: string, runtime: string, branch: string | null): string {
  const where = branch ? m().onBranch(branch) : m().inProjectFolder;
  return run.task.pipeline_id ? m().stageStarted(run.at.stage.name, agent, runtime, where) : m().runStarted(agent, runtime, where);
}

const roleBrief = (isReview: boolean): string[] => (isReview ? [m().memoryReaderBrief, m().reviewTools] : [m().memoryBrief, m().workTools]);
export const runSystemPrompt = (agentPrompt: string, isReview: boolean, contract: StepContract, readOnly: boolean): string => [agentPrompt, readOnly ? m().readOnlyBrief : '', ...roleBrief(isReview), contractBrief(contract), proseRulesText(), m().replyIn].filter(Boolean).join('\n\n');

const limitsOf = (run: AgentRun, runtime: AgentRuntime, env: Record<string, string>) => isolationFor(run, env.DUCKDOCK_HOME ?? tmpdir(), runtime.sessionFiles?.(run.worktree, env) ?? []);

function inboxOf(run: AgentRun, runtime: AgentRuntime): Pick<RunSpec, 'inbox'> {
  if (!runtime.steers) return {};
  run.state.listens = true;
  return { inbox: { take: () => takeSteered(run.task.id, run.state).map((text) => m().steered(text)) } };
}

const promptOfRun = (spec: RunSpec, ctx: ToolContext): string => JSON.stringify({
  system: spec.systemPrompt,
  tools: runToolsOf(ctx).map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
  servers: Object.keys(spec.tools).filter((name) => name !== DUCKDOCK_SERVER).sort(),
});

export async function startAgent(run: AgentRun): Promise<Started> {
  const { task, at: { project, stage }, state: { runId } } = run;
  const inPipeline = !!task.pipeline_id;
  const isReview = run.type.readOnly === true;
  const { agent, runtime, connection, model } = await performerOf(run);

  const { worktree, branch } = await copyFor(run);
  refuseShutPlace(runtime, worktree, connectionEnv(connection), runIsolated(run));
  const fresh = present(getTask(task.id), 'task');
  const sessionKey = agent.id;
  const session = readJson(fresh.sessions, agentSessions, {})[sessionKey] ?? null;
  const sessionId = session?.id ?? null;
  const startedAt = Date.now();
  let prompt = await promptFor(run, fresh, sessionId, { turns: agent.max_turns, at: startedAt });
  setTask(task.id, { ...copyFields(worktree, branch), pending_input: inputLeft(task.id, fresh.pending_input), wake: null, activity: m().startingAgent, ...(inPipeline ? {} : { agent_id: agent.id }) }, false);
  addEvent(task.id, 'system', 'dock', startedLine(run, agent.name, runtime.label, branch), { runId });
  noteNeeded(fresh, runId, sessionId);

  const port = browses(agent, stage) ? await freePort() : 0;
  const sandbox = await sandboxEnv(task.id, port);
  const linked = linkedProjects(project);
  const skills = runSkills(project, [...skillNames(agent.skills), ...skillNames(stage.skills), ...skillNames(fresh.skills)], runtime.id === 'claude-code');
  if (skills.length && !sessionId) addEvent(task.id, 'system', 'dock', m().skillsAttached(skills.map((s) => s.name).join(', ')), { runId });
  if (!sessionId) for (const cut of cutRules(worktree)) addEvent(task.id, 'system', 'dock', m().rulesCut(cut.file, cut.kb, cut.read_kb), { runId });
  const ctx: ToolContext = { projectId: project.id, taskId: task.id, author: agent.name, readOnly: isReview, role: isReview ? 'review' : 'work', outcome: run.outcome, skills, linked, output: askedOutput(stage), worktree, contract: contractOf(stage), stepTools: run.type.tools };
  const own = runToolParts(ctx, runtime.ownTools === true);
  run.closeBridge = own.close;
  const pages = [...new Set([...readJson(fresh.pages, pageIds, []), ...linkedPages(fresh.description)])];
  const standards = standardsBrief(project.id);
  if (!sessionId) await refreshDocuments(project.id);
  const known = sessionId ? [] : [attachedPages(pages), await memoryBriefFor(project.id, `${fresh.title}\n${fresh.description}`, [...pages, ...standards.ids, ...taskFamilyRefs(task.id)])];
  const runContext = [...projectGuides(worktree, agent.name), environmentBrief(project.id), reachBrief(run, port), subagentBrief(run), skillsPrompt(skills), linkedPrompt(linked)];
  const projectText = [rulePages(agent.prompt, project.id), standards.text];
  const brief = [...known, ...runContext].filter(Boolean).join('\n\n');
  const images = sessionId ? [] : picturesIn(fresh.description);
  if (images.length) prompt = `${prompt}\n\n${m().picturesAttached(images.length)}`;
  const env = { ...(runtime.ownTools ? {} : connectionEnv(connection)), ...sandbox };
  const limits = limitsOf(run, runtime, env);
  const afterPerson = sessionId !== null && !!taskReport(fresh).held;
  const spec: RunSpec = {
    cwd: worktree,
    ...(run.place ? { prefix: run.place.prefix } : {}),
    taskId: task.id,
    nearKnowledge: knowledgeNear(project.id, worktree),
    connectionId: connection.id,
    native: own.native,
    images,
    prompt: brief ? `${brief}\n\n---\n\n${prompt}` : prompt,
    systemPrompt: [runSystemPrompt(agent.prompt, isReview, contractOf(stage), readsOnly(run)), ...projectText].filter(Boolean).join('\n\n'),
    model,
    ...effortOfRun(agent),
    maxTurns: agent.max_turns,
    sessionId,
    abort: run.state.abort,
    env,
    tools: { ...toolsFor(stage), ...own.tools, ...(port ? { playwright: browserServer(task.id, hostsFor(run), port) } : {}) },
    guard: guardOf(run, limits.isolation, port),
    localPorts: runPorts(run, port),
    clock: { started: startedAt, limitMs: policyOf(stage).timeoutMs },
    after: afterOf(run),
    ...inboxOf(run, runtime),
    waitsOnPerson: personWaits(run, afterPerson),
    resumedAfterPerson: afterPerson,
    ...withoutToolsOf(run),
    repoSettings: trustsRepoSettings(project),
    ...extensionRunParts(project.id),
    ...limits,
  };
  setRunPrompt(runId, promptOfRun(spec, ctx));
  ctx.launch = runLaunch({ readOnly: readsOnly(run), guard: spec.guard, isolation: limits.isolation, env: sandbox, ports: runPorts(run, port), cwd: worktree, prefix: spec.prefix });
  return { agent, sessionKey, session, stream: runtime.start(spec), port, connectionId: connection.id, again: { runtime, spec, ctx } };
}
