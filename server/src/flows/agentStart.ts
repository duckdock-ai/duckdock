import { announce } from '../platform/lifecycle.js';
import { BASE_MOVE } from '../map/mapShapes.shared.js';
import { overBudget } from '../projects/budget.js';
import { carryFiles } from '../projects/carried.js';
import { readJson } from '../platform/stored.js';
import { environmentBrief } from '../projects/environments.js';
import { linkedProjects, linkedPrompt } from '../projects/linked.js';
import { picturesIn } from '../platform/files.js';
import { skillsPrompt, taskSkills } from '../knowledge/skills.js';
import { skillNames } from '../db/skillNames.js';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import { runToolParts, runToolsOf } from './bridge.js';
import { DUCKDOCK_SERVER } from '../platform/toolServer.js';
import { projectGuides } from './projectGuides.js';
import { proseRulesText } from '../platform/prose.js';
import { refreshDocuments } from '../knowledge/documents.js';
import { knowledgeNear } from '../knowledge/nearFiles.js';
import { taskKnowledge, taskPages } from '../knowledge/taskKnowledge.js';
import { rulePages, standardsBrief, type StepContract, type ToolContext } from '../knowledge/memory.js';
import { runtimes } from '../agents/adapters/index.js';
import { cutRules, trustsRepoSettings } from '../agents/adapters/projectRules.js';
import { repoSettingsNow, rulesOfRun, type RunRules } from './repoSettings.js';
import { NETWORK_ASK, type AgentRuntime, type Isolation, type RunSpec, type RuntimeNeed } from '../agents/adapters/types.js';
import type { HostCheck } from '../agents/adapters/duckdock/proxy.js';
import { contractRefusal } from '../agents/adapters/contract.js';
import { BRIEF_EVENT, briefDetail } from './stepBrief.shared.js';
import { addEvent, getAgent, getTask, inputLeft, setRunPrompt, setTask, startRunRow, taskReport, RUN_KIND, type Project, type Task } from '../db.js';
import { BROWSER_TOOLS, browserFor } from './browser.js';
import { freePort } from '../platform/net.js';
import { connectionEnv, placeAgent } from '../agents/connections.js';
import { refuseShutPlace } from './policy.js';
import { dropWorktree, forkPointOf, markStepStart } from '../platform/git.js';
import { isLocal, openPlace, placeFor, placeRefusal, runtimeNeeds } from '../places/places.js';
import type { Entered, GitReach, Opened } from '../places/place.js';
import { gitPlacesOf } from './gitPlaces.js';
import { gitDirOf } from '../platform/shadow.js';
import { lendModel, proxiable } from '../places/modelProxy.js';
import type { Connection } from '../db.js';
import { m } from '../platform/i18n.js';
import { extensionRunParts } from './extensionPoints.js';
import { AgentRun, Started, agentSessions, takeSteered } from './agentRun.js';
import { askedOutput, contractBrief, contractOf, promptFor } from './stepBrief.js';
import { noteNeeded } from './handoff.js';
import { CHECK_TIMEOUT_MS, heldForHosts, policyOf, runCheck } from './stepPolicy.js';
import type { Held } from '../shapes/stepResult.shared.js';
import { folderConfinement, runLaunch } from './confinement.js';
import { guardInsteadOfSandbox } from './unsandboxed.js';
import { afterOf, browses, mayGuardInsteadOfSandbox, effortOfRun, guardOf, isolationFor, needsOf, runPorts, reachBrief, readsOnly, runIsolated, sandboxEnv, cachesOf, holdOf, personWaits, subagentBrief, toolsFor, withoutToolsOf } from './agentLimits.js';
import { present } from '../platform/present.shared.js';
import { researchModel } from './researchModel.js';

const SANDBOX_NEED: RuntimeNeed[] = ['isolation'];

async function performerOf(run: AgentRun) {
  const { task, at: { stage }, state } = run;
  const agent = getAgent(stage.agent_id);
  if (!agent) throw new Error(m().stageHasNoAgent(stage.name));
  const refusal = overBudget(run.at.project, task);
  if (refusal) throw new Error(refusal);
  const placed = await placeAgent(agent);
  const { connection, runtime: runtimeId } = placed;
  const { model, own } = await researchModel(agent, task, placed);
  if (own) run.research = { on: model, own };
  const runtime = runtimes[runtimeId];
  if (!runtime) throw new Error(m().unknownRuntime(runtimeId));
  const place = placeFor(task, stage, agent, run.at.project);
  if (mayGuardInsteadOfSandbox(run) && placeRefusal(place, SANDBOX_NEED) !== null) guardInsteadOfSandbox(run, runtime, readsOnly(run));
  const refused = contractRefusal(runtime, runtimeNeeds(place, needsOf(run))) ?? placeRefusal(place, needsOf(run)) ?? await runtime.refusal?.(connection.id, model);
  if (refused) throw new Error(refused);
  run.place = await openPlace(place);
  if (run.place.keepsKeysOut && !runtime.ownTools && !proxiable(connection) && !isLocal(place)) throw new Error(m().subscriptionOffPlace);
  run.spend.ranOn(model);
  run.spend.servedBy(connection);
  startRunRow({ id: state.runId, kind: run.type.readOnly === true ? RUN_KIND.review : RUN_KIND.work, projectId: task.project_id, taskId: task.id, agent: agent.name, runtime: runtimeId, model, connectionId: connection.id });
  return { agent, runtime, connection, model };
}
function noteCarried(task: Task, { copied, skipped }: { copied: string[]; skipped: string[] }) {
  if (copied.length) addEvent(task.id, 'system', 'dock', m().carried(copied.join(', ')));
  if (skipped.length) addEvent(task.id, 'system', 'dock', m().notCarried(skipped.join(', ')));
}

const allowAll = async () => ({ allow: true });
function gitReach(project: Project, worktree: string, branch: string | null): GitReach {
  const store = gitDirOf(project.repo_path);
  return { store, ...gitPlacesOf(worktree, store, branch) };
}
export function enterForSteps(opened: Opened, project: Project, task: Pick<Task, 'id'>, worktree: string, branch: string | null): Promise<Entered> {
  const check = folderConfinement(project, worktree, { id: task.id, branch })?.check ?? allowAll;
  return opened.enter({ taskId: task.id, worktree, git: () => gitReach(project, worktree, branch), readOnly: false, check });
}

export class PrepareFailed extends Error { constructor(message: string, readonly held: Held | null = null) { super(message); } }
const WRITE_REFUSED = /\b(EPERM|EACCES|EROFS|PermissionDenied|Operation not permitted|Permission denied|Read-only file system)\b/i;
export async function workplace(project: Project, task: Task, opened: Opened): Promise<{ worktree: string; branch: string }> {
  const { worktree, branch, made } = await opened.workspace.prepare(project, task);
  if (!task.placed_on) setTask(task.id, { placed_on: opened.place.id }, false);
  if (!task.start_commit) setTask(task.id, { start_commit: await forkPointOf(project, worktree) }, false);
  const command = project.prepare_command;
  if (made) noteCarried(task, await carryFiles(project, worktree));
  if (!made || !command) return { worktree, branch };
  setTask(task.id, { activity: m().preparing(command), heartbeat: Date.now() }, false);
  const entered = await enterForSteps(opened, project, task, worktree, branch);
  const confinement = folderConfinement(project, worktree, { id: task.id, branch });
  const prepared = await runCheck(command, worktree, confinement, CHECK_TIMEOUT_MS, entered.at).finally(() => entered.close());
  if (!prepared.ok) {
    await dropWorktree(project, worktree);
    const held = heldForHosts(prepared, m().preparingDoing(command));
    if (held) throw new PrepareFailed(held.text, held);
    const sandboxed = confinement !== null && entered.at?.confines !== true;
    throw new PrepareFailed(sandboxed && WRITE_REFUSED.test(prepared.output) ? m().prepareWriteRefused(command, prepared.output) : m().prepareFailed(command, prepared.output));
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

const roleBrief = (isReview: boolean): string[] => (isReview ? [m().memoryReaderBrief, m().reviewTools] : [m().memoryBrief, m().diagramBrief, m().workTools]);
export const runSystemPrompt = (agentPrompt: string, isReview: boolean, contract: StepContract, readOnly: boolean): string => [agentPrompt, readOnly ? m().readOnlyBrief : '', ...roleBrief(isReview), contractBrief(contract), proseRulesText(), m().replyIn].filter(Boolean).join('\n\n');

const limitsOf = (run: AgentRun, runtime: AgentRuntime, env: Record<string, string>) => isolationFor(run, env.DUCKDOCK_HOME ?? tmpdir(), [...(runtime.sessionFiles?.(run.worktree, env) ?? []), ...(extensionRunParts(run.task.project_id).plugins ?? [])]);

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

interface PlacedRun { entered: Entered; keys: Record<string, string>; close(): void }
async function placedRun(run: AgentRun, performer: { runtime: AgentRuntime; connection: Connection }, copy: { worktree: string; branch: string | null }, check: HostCheck): Promise<PlacedRun> {
  const opened = present(run.place, 'place of the run');
  const { runtime, connection } = performer;
  const entered = await opened.enter({ taskId: run.task.id, worktree: copy.worktree, git: () => gitReach(run.at.project, copy.worktree, copy.branch), readOnly: readsOnly(run), check });
  try {
    if (!entered.at.here) addEvent(run.task.id, 'system', 'dock', entered.recreated ? m().placeRecreated(opened.place.name) : m().workingOn(opened.place.name), { runId: run.state.runId });
    const refused = !entered.at.here && runtime.placeRefusal ? await runtime.placeRefusal(entered.at, copy.worktree, opened.place.name) : null;
    if (refused) throw new Error(refused);
    const lent = !runtime.ownTools && opened.keepsKeysOut && proxiable(connection) ? lendModel(connection, runtime.id) : null;
    const keys = runtime.ownTools ? {} : lent ? lent.env : connectionEnv(connection);
    return { entered, keys, close: () => { lent?.revoke(); entered.close(); } };
  } catch (e) { entered.close(); throw e; }
}

const runtimeIsolation = (run: AgentRun, placed: PlacedRun, isolation: Isolation | undefined): { isolation?: Isolation } => (isolation && !placed.entered.at.confines && !run.guardOnly ? { isolation } : {});

function keepBrief(run: AgentRun, sessionId: string | null, agentName: string, sent: { message: string; context: string }) {
  if (sessionId) return;
  const step = run.task.pipeline_id ? run.at.stage.name : '';
  addEvent(run.task.id, BRIEF_EVENT, agentName, sent.message, { runId: run.state.runId, detail: briefDetail({ step, context: sent.context }) });
}

const searchesIn = (run: AgentRun, runtime: AgentRuntime, connectionId: string, model: string): boolean => runtime.searches?.(connectionId, model, runIsolated(run)) === true;

const decisionsGiven = (run: AgentRun): Pick<ToolContext, 'decisions'> => (run.decisions ? { decisions: run.decisions.given.map((one) => one.id) } : {});

async function repositoryReads(run: AgentRun, worktree: string): Promise<{ repoSettings: boolean; rules: RunRules }> {
  const { task, at: { project }, state: { runId } } = run;
  const repoSettings = await repoSettingsNow(project, worktree);
  if (trustsRepoSettings(project) && !repoSettings) addEvent(task.id, 'system', 'dock', m().repoSettingsHeld(project.base_branch), { runId });
  const rules = await rulesOfRun(project, worktree, run.inPlace === true);
  if (rules.held) addEvent(task.id, 'system', 'dock', m().rulesFromBase(project.base_branch), { runId });
  return { repoSettings, rules };
}

export async function startAgent(run: AgentRun): Promise<Started> {
  const { task, at: { project, stage }, state: { runId } } = run;
  const inPipeline = !!task.pipeline_id;
  const isReview = run.type.readOnly === true;
  const { agent, runtime, connection, model } = await performerOf(run);

  const { worktree, branch } = await copyFor(run);
  const hostCheck: { now: HostCheck } = { now: allowAll };
  const placed = await placedRun(run, { runtime, connection }, { worktree, branch }, (host) => hostCheck.now(host));
  run.closePlace = placed.close;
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
  const sandbox = await sandboxEnv(task.id, port, cachesOf(run));
  const linked = linkedProjects(project);
  const { skills, listed, pointer } = taskSkills(project, [...skillNames(agent.skills), ...skillNames(stage.skills), ...skillNames(fresh.skills)], runtime.id === 'claude-code');
  if (listed.length && !sessionId) addEvent(task.id, 'system', 'dock', m().skillsAttached(listed.map((s) => s.name).join(', ')), { runId });
  const { repoSettings, rules } = await repositoryReads(run, worktree);
  if (!sessionId) for (const cut of cutRules(worktree, rules.files)) addEvent(task.id, 'system', 'dock', m().rulesCut(cut.file, cut.kb, cut.read_kb), { runId });
  const ctx: ToolContext = { projectId: project.id, taskId: task.id, author: agent.name, readOnly: isReview, role: isReview ? 'review' : 'work', outcome: run.outcome, skills, linked, output: askedOutput(stage), worktree, contract: contractOf(stage), stepTools: run.type.tools, ownPort: port, ...decisionsGiven(run) };
  const own = runToolParts(ctx, runtime.ownTools === true);
  run.closeBridge = own.close;
  const pages = taskPages(fresh);
  const standards = standardsBrief(project.id);
  if (!sessionId) { await refreshDocuments(project.id); announce('baseMoved', { projectId: project.id, by: BASE_MOVE.external }); }
  const known = sessionId ? [] : await taskKnowledge(project.id, fresh, pages, standards.ids);
  const runContext = [...projectGuides(worktree, agent.name, rules.files), environmentBrief(project.id), reachBrief(run, port, searchesIn(run, runtime, connection.id, model)), subagentBrief(run), skillsPrompt(listed), linkedPrompt(linked)];
  const projectText = [rulePages(agent.prompt, project.id), standards.text];
  const brief = [...known, ...runContext].filter(Boolean).join('\n\n');
  const images = sessionId ? [] : picturesIn(fresh.description);
  if (images.length) prompt = `${prompt}\n\n${m().picturesAttached(images.length)}`;
  const env = { ...placed.keys, ...sandbox, ...placed.entered.env };
  const { isolation, ...limits } = limitsOf(run, runtime, env);
  const afterPerson = sessionId !== null && !!taskReport(fresh).held;
  const guard = guardOf(run, isolation, port, holdOf(run));
  const browser = await browserFor(run, port, guard);
  const spec: RunSpec = {
    cwd: worktree,
    at: placed.entered.at,
    taskId: task.id,
    nearKnowledge: knowledgeNear(project.id, worktree),
    connectionId: connection.id,
    native: own.native,
    images,
    prompt: brief ? `${brief}\n\n---\n\n${prompt}` : prompt,
    systemPrompt: [runSystemPrompt(agent.prompt, isReview, contractOf(stage), readsOnly(run)), pointer, ...projectText].filter(Boolean).join('\n\n'),
    model,
    ...effortOfRun(agent),
    maxTurns: agent.max_turns,
    sessionId,
    abort: run.state.abort,
    env,
    tools: { ...toolsFor(stage), ...own.tools, ...(browser ? { [BROWSER_TOOLS]: browser } : {}) },
    guard,
    localPorts: runPorts(run, port),
    clock: { started: startedAt, limitMs: policyOf(stage).timeoutMs },
    after: afterOf(run),
    ...inboxOf(run, runtime),
    waitsOnPerson: personWaits(run, afterPerson),
    asksPerson: holdOf(run) > 0,
    resumedAfterPerson: afterPerson,
    ...withoutToolsOf(run),
    repoSettings,
    rulesFiles: rules.files,
    rulesHeld: rules.held,
    ...extensionRunParts(project.id),
    ...limits,
    ...runtimeIsolation(run, placed, isolation),
  };
  hostCheck.now = async (host) => spec.guard(NETWORK_ASK, { host }, false);
  setRunPrompt(runId, promptOfRun(spec, ctx));
  keepBrief(run, sessionId, agent.name, { message: prompt, context: brief });
  ctx.launch = runLaunch({ readOnly: readsOnly(run), guard: spec.guard, ...runtimeIsolation(run, placed, isolation), env: { ...sandbox, ...placed.entered.env }, ports: runPorts(run, port), cwd: worktree, at: placed.entered.at });
  return { agent, sessionKey, session, stream: runtime.start(spec), port, connectionId: connection.id, again: { runtime, spec, ctx } };
}
