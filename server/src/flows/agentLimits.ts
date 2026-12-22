import { z } from 'zod';
import { createHash } from 'node:crypto';
import { effortOf } from '../platform/effort.shared.js';
import { INTERNET_OFF } from '../agents/internet.shared.js';
import { DUCKDOCK_TOOL } from '../platform/toolServer.js';
import { SUBAGENT_TOOL } from '../agents/adapters/claudeSubagents.js';
import { extensionPluginAgents, toolAllowed } from './extensionPoints.js';
import { MAX_SUBAGENTS } from '../agents/subagents.shared.js';
import { join } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { MALFORMED_CALL, NETWORK_ASK, summarize, type AfterVerdict, type GuardVerdict, type RunSpec, type RuntimeNeed, type ToolOutcome } from '../agents/adapters/types.js';
import { addEvent, getAgent, getAsk, type Ask, getConnection, getProject, getTask, livePermissionRulesOf, setRunSpent, type Agent, type Stage } from '../db.js';
import { overBudget } from '../projects/budget.js';
import { connectionBudgetSpent } from '../agents/connections.js';
import type { Failure } from '../agents/providers.shared.js';
import { holds, type Held } from '../shapes/stepResult.shared.js';
import { holdForAnswer, noteUnasked, openAsk, personKey, toldOf } from './asks.js';
import { decide, scopesOf, type Decision, type Scoped } from './permissions.js';
import { actionsOf, type Action } from './permissionActions.js';
import type { RunOutcome } from './runtools.js';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { freePort } from '../platform/net.js';
import { m } from '../platform/i18n.js';
import { allowedHosts } from '../projects/hosts.js';
import { fileWriters, guard, isolated, isolationOf, localReachOf, pageAddressVerdict, runTemp, toolCacheEnv, type Guarded } from './policy.js';
import { runningPorts } from './confinement.js';
import { sharedTools } from '../agents/toolservers.js';
import { AgentRun } from './agentRun.js';
import { personAfter } from './route.js';
import { readOnlyCommand } from './catalogue.js';
import { commandInside, unattended } from './unsandboxed.js';

const BUDGET_FAILURE: Failure = 'budget';

export async function sandboxEnv(taskId: string, port: number, cachesFor: string | null): Promise<Record<string, string>> {
  return { ...runTemp(join(tmpdir(), `duckdock-sandbox-${taskId}`)), ...(cachesFor ? toolCacheEnv(DUCKDOCK_HOME, cachesFor) : {}), DUCKDOCK_NO_DIALOGS: '1', ...(port ? { PORT: String(port), DUCKDOCK_WEB_PORT: String(port), DUCKDOCK_PORT: String(await freePort()) } : {}) };
}

const onlyReads = (stage: Stage) => stage.limits?.files === 'read' || getAgent(stage.agent_id)?.read_only === 1;
const editsClosed = (run: AgentRun) => decide({ kind: 'edit', subject: '', where: { folder: run.worktree, boxed: true }, scoped: scopedOf(run) }).effect === 'deny';
export const readsOnly = (run: AgentRun) => run.type.readOnly === true || onlyReads(run.at.stage) || editsClosed(run);
const offline = (stage: Stage) => stage.limits?.network === 'local' || getAgent(stage.agent_id)?.internet === INTERNET_OFF;
const localOnly = (run: AgentRun) => offline(run.at.stage);
const guardOnly = (run: AgentRun): boolean => run.guardOnly === true;
export const runIsolated = (run: AgentRun): boolean => !guardOnly(run) && (isolated(run.at.project) || offline(run.at.stage) || readsOnly(run));
export const cachesOf = (run: AgentRun): string | null => (runIsolated(run) ? run.at.project.repo_path : null);
export const mayGuardInsteadOfSandbox = (run: AgentRun): boolean => !localOnly(run) && runIsolated(run);
const hostsListed = (run: AgentRun): boolean => isolated(run.at.project) || guardOnly(run);
const asksForHosts = (run: AgentRun) => !localOnly(run) && hostsListed(run);
const ANY = '*';
const scopedOf = (run: AgentRun): Scoped => ({
  project: run.at.project.id, person: personKey(run.task.author), step: `${run.at.pipeline.id}/${run.at.stage.id}`, agent: run.at.stage.agent_id ?? '', task: run.task.id, session: '',
});
const whereOf = (run: AgentRun) => ({ folder: run.worktree, boxed: runIsolated(run) });
const allowedByRules = (run: AgentRun): string[] =>
  livePermissionRulesOf('host', scopesOf(scopedOf(run))).filter((rule) => rule.effect === 'allow' && rule.pattern !== ANY && !rule.once).map((rule) => rule.pattern);
export function hostsFor(run: AgentRun): string[] | null {
  if (localOnly(run)) return [];
  return hostsListed(run) ? [...allowedHosts(run.at.project), ...allowedByRules(run)] : null;
}
function asked(run: AgentRun, kind: string, subject: string, decision: Extract<Decision, { effect: 'ask' }>, why = ''): string {
  const ask = openAsk({
    kind, asker: 'task', subject, risk: decision.risk, why, place: run.worktree, project_id: run.at.project.id, task_id: run.task.id, run_id: run.state.runId,
    agent: run.at.stage.name, person: run.task.author || null, patterns: decision.patterns, cause_rule_id: decision.rule,
  });
  if (!run.outcome.asks.includes(ask.id)) run.outcome.asks.push(ask.id);
  return ask.id;
}
export const ASK_HOLD_MS = 90_000;
const holding = new WeakMap<AgentRun, Promise<unknown>>();
async function heldVerdict(run: AgentRun, id: string, unanswered: GuardVerdict, holdMs: number): Promise<GuardVerdict> {
  const ask = getAsk(id);
  if (!ask || !holdMs) return unanswered;
  const waited = holdForAnswer(ask, holdMs, run.state.abort.signal);
  holding.set(run, waited);
  const answer = await waited;
  if (holding.get(run) === waited) holding.delete(run);
  if (!answer?.choice) return unanswered;
  const at = run.outcome.asks.indexOf(id);
  if (at >= 0) run.outcome.asks.splice(at, 1);
  return answer.choice === 'refuse' ? { allow: false, reason: toldOf(answer, answer.choice, answer.note) } : { allow: true };
}
const nobodyToAsk = (run: AgentRun): boolean => guardOnly(run) && unattended(run.task);
export const holdOf = (run: AgentRun): number => (nobodyToAsk(run) ? 0 : ASK_HOLD_MS);
const unanswered = (subject: string): GuardVerdict => ({ allow: false, reason: m().unattendedRefused(subject) });
const COMMAND_KIND = 'command';
const readsInside = (run: AgentRun, action: Action): boolean => !action.subject || (readOnlyCommand(action.subject) && commandInside(action.subject, run.worktree));
interface Reach { kind: string; subject: string; said: string; seen: Record<string, string> }
function reachOf(refused: GuardVerdict): Reach {
  if (refused.host) return { kind: 'host', subject: refused.host, said: m().hostAsked(refused.host), seen: { host: refused.host } };
  if (refused.page) return { kind: 'page', subject: refused.page.host, said: m().hostAsked(refused.page.host), seen: { url: refused.page.url } };
  const query = refused.search ?? '';
  return { kind: 'search', subject: query, said: m().searchAsked(query), seen: { query } };
}
function ranUnasked(run: AgentRun, kind: string, subject: string, decision: Decision, seen: Record<string, unknown>): void {
  if (decision.effect !== 'allow' || !decision.rule) return;
  const key = `${kind} ${JSON.stringify(seen)}`;
  if (run.outcome.unasked.includes(key)) return;
  run.outcome.unasked.push(key);
  noteUnasked({ kind, asker: 'task', subject, input: seen, risk: decision.rule.risk, place: run.worktree, project_id: run.at.project.id, task_id: run.task.id, run_id: run.state.runId, agent: run.at.stage.name, person: run.task.author || null, patterns: null }, decision.rule);
}
const fromShell = (run: AgentRun, tool: string, decision: Extract<Decision, { effect: 'ask' }>): { why: string; decision: Extract<Decision, { effect: 'ask' }> } => {
  if (tool !== NETWORK_ASK) return { why: '', decision };
  return { why: run.outcome.lastShell, decision: readsPages(run) ? { ...decision, risk: m().riskShellReach } : decision };
};
async function askedReach(run: AgentRun, refused: GuardVerdict, tool: string, holdMs: number): Promise<GuardVerdict> {
  const reach = reachOf(refused);
  if (!asksForHosts(run)) return refused;
  const decision = decide({ kind: reach.kind, subject: reach.subject, where: whereOf(run), scoped: scopedOf(run) });
  if (decision.effect === 'deny') return { allow: false, reason: decision.reason };
  if (decision.effect === 'allow') { ranUnasked(run, reach.kind, reach.subject, decision, reach.seen); return { allow: true }; }
  if (nobodyToAsk(run)) return unanswered(reach.subject);
  const shell = fromShell(run, tool, decision);
  const verdict = await heldVerdict(run, asked(run, reach.kind, reach.subject, shell.decision, shell.why), { allow: false, reason: reach.said }, holdMs);
  return verdict.allow ? { allow: true } : verdict;
}
async function permitted(run: AgentRun, tool: string, input: Record<string, unknown>, holdMs: number): Promise<GuardVerdict> {
  for (const action of actionsOf(tool, input, run.worktree)) {
    const strict = guardOnly(run) && readsOnly(run) && action.kind === COMMAND_KIND && !readsInside(run, action);
    const decision = decide({ kind: action.kind, subject: action.subject, where: whereOf(run), scoped: scopedOf(run), unmatchedAsks: strict });
    ranUnasked(run, action.kind, action.subject, decision, { tool });
    if (decision.effect === 'deny') return { allow: false, reason: decision.reason };
    if (decision.effect === 'ask') {
      if (nobodyToAsk(run)) return unanswered(action.subject);
      const verdict = await heldVerdict(run, asked(run, action.kind, action.subject, decision, action.why), { allow: false, reason: m().ask.asked(action.subject) }, holdMs);
      if (!verdict.allow) return verdict;
    }
  }
  return { allow: true };
}
const subjectsOf = (ids: string[]) => ids.flatMap((id) => getAsk(id)?.subject ?? []);
const SHELL_KIND = 'host';
const SHELL_TOOLS = new Set(['Bash', 'BashSession']);
const programOf = (command: string): string => command.trim().split(/\s+/)[0] ?? '';
const fromTheShell = (ask: Ask): boolean => ask.kind === SHELL_KIND && !!ask.why;
function heldText(asks: Ask[]): string {
  const plain = asks.filter((ask) => !fromTheShell(ask)).map((ask) => ask.subject);
  const shell = asks.filter(fromTheShell).map((ask) => m().ask.shellLine(ask.subject, programOf(ask.why), ask.risk === m().riskShellReach));
  return m().ask.held(plain, shell);
}
export function heldForAsks(outcome: Pick<RunOutcome, 'asks' | 'pausedFor'>): Held | null {
  if (outcome.pausedFor.length) return holds(m().agentDenialsHeld(outcome.pausedFor), true, outcome.asks);
  return outcome.asks.length ? holds(heldText(outcome.asks.flatMap((id) => getAsk(id) ?? [])), true, outcome.asks) : null;
}
export function effortOfRun(agent: Pick<Agent, 'effort'>): Pick<RunSpec, 'effort'> {
  const effort = effortOf(agent.effort);
  return effort ? { effort } : {};
}
export const tempBrief = (boxed: boolean): string => (boxed ? m().tempBrief : '');
const ANY_SITE = 'any.site';
export const reachesPublic = (run: AgentRun) => !localOnly(run) && decide({ kind: 'host', subject: ANY_SITE, where: whereOf(run), scoped: scopedOf(run) }).effect === 'allow';
export const readsPages = (run: AgentRun) => !localOnly(run) && decide({ kind: 'page', subject: ANY_SITE, where: whereOf(run), scoped: scopedOf(run) }).effect === 'allow';
export function reachBrief(run: AgentRun, port: number, searches: boolean): string {
  const reach = hostsFor(run);
  return [tempBrief(runIsolated(run)), guardOnly(run) ? (readsOnly(run) ? m().unsandboxedBrief : m().unsandboxedWorkBrief) : '', reach ? m().internetBrief(reach) : '', reach && readsPages(run) ? m().pagesOpenBrief : '', asksForHosts(run) ? m().askForHostsBrief(searches) : '', readsOnly(run) ? '' : m().serverBrief, port ? m().browserBrief(port) : ''].filter(Boolean).join('\n\n');
}
export const browses = (agent: Pick<Agent, 'browser'>, stage: Stage) => !!agent.browser && stage.limits?.browser !== 'off';
export function toolsFor(stage: Stage): ReturnType<typeof sharedTools> {
  const all = sharedTools();
  const allowed = stage.limits?.tools;
  return allowed ? Object.fromEntries(Object.entries(all).filter(([slug]) => allowed.includes(slug))) : all;
}

export const subagentsOf = (run: AgentRun): number => run.at.stage.limits?.subagents ?? getAgent(run.at.stage.agent_id)?.subagents ?? 0;
export const PLUGIN_AGENT_RUNS = MAX_SUBAGENTS;
const pluginAgentsOf = (run: AgentRun): string[] => (run.at.stage.limits?.subagents === 0 ? [] : extensionPluginAgents(run.task.project_id));
interface PersonWaitRun { at: { pipeline: Pick<AgentRun['at']['pipeline'], 'stages' | 'edges'>; stage: Stage }; outcome: Pick<AgentRun['outcome'], 'question' | 'asks'> }
export function personWaits(run: PersonWaitRun, resumedAfterPerson: boolean): () => boolean {
  const fromStart = resumedAfterPerson || personAfter(run.at.pipeline, run.at.stage);
  return () => fromStart || !!run.outcome.question || run.outcome.asks.length > 0;
}
export function withoutToolsOf(run: AgentRun): Pick<RunSpec, 'withoutTools'> {
  return subagentsOf(run) || pluginAgentsOf(run).length ? {} : { withoutTools: [SUBAGENT_TOOL] };
}
export const subagentBrief = (run: AgentRun): string => {
  const allowed = subagentsOf(run);
  const plugins = pluginAgentsOf(run);
  return [allowed ? m().subagentsBrief(allowed) : '', plugins.length ? m().pluginAgentsBrief(plugins, PLUGIN_AGENT_RUNS) : ''].filter(Boolean).join('\n\n');
};
const subagentType = z.object({ subagent_type: z.string().optional() });
function subagentGuard(run: AgentRun) {
  const plugins = pluginAgentsOf(run);
  let own = 0;
  let fromPlugins = 0;
  return (tool: string, toolInput: Record<string, unknown>): GuardVerdict | null => {
    if (tool !== SUBAGENT_TOOL) return null;
    const type = subagentType.safeParse(toolInput).data?.subagent_type ?? '';
    if (plugins.includes(type)) {
      fromPlugins += 1;
      return fromPlugins > PLUGIN_AGENT_RUNS ? { allow: false, reason: m().pluginAgentsSpent(PLUGIN_AGENT_RUNS) } : null;
    }
    own += 1;
    if (own <= subagentsOf(run)) return null;
    return { allow: false, reason: subagentsOf(run) ? m().subagentsSpent(subagentsOf(run)) : m().onlyPluginAgents(plugins) };
  };
}

export const DENIALS_IN_A_ROW = 3;
export const DENIALS_IN_ALL = 20;
export const LAST_DENIALS_SHOWN = 5;
function denialCount() {
  let row = 0;
  let all = 0;
  const last: string[] = [];
  return {
    allowed: () => { row = 0; },
    denied(line: string): string[] | null {
      row += 1;
      all += 1;
      last.push(line);
      last.splice(0, last.length - LAST_DENIALS_SHOWN);
      return row >= DENIALS_IN_A_ROW || all >= DENIALS_IN_ALL ? [...last] : null;
    },
  };
}

const malformedCall = z.object({ tool: z.string(), raw: z.string() });
function malformedVerdict(repeats: RepeatGuard, input: Record<string, unknown>, told: (tool: string, v: GuardVerdict) => GuardVerdict): GuardVerdict {
  const call = malformedCall.parse(input);
  const repeat = repeats.check(call.tool, { malformed: call.raw }, '');
  if (repeat.stop) return told(call.tool, repeat.stop);
  return repeat.note ? { allow: true, note: repeat.note } : { allow: true };
}

async function inThePrivateNetwork(at: Guarded, tool: string, input: Record<string, unknown>, verdict: GuardVerdict): Promise<GuardVerdict> {
  if (!verdict.allow && !verdict.page) return verdict;
  return (await pageAddressVerdict(tool, input, at)) ?? verdict;
}

export function guardOf(run: AgentRun, isolation?: RunSpec['isolation'], port = 0, holdMs = 0): RunSpec['guard'] {
  const { task, state: { runId }, worktree } = run;
  const at = { cwd: worktree, readOnly: readsOnly(run), hosts: hostsFor(run), unreadable: isolation?.denyRead ?? [], ...(isolation?.shut ? { shut: isolation.shut } : {}), localPorts: runPorts(run, port) };
  const agent = run.at.stage.name;
  const repeats = repeatsOf(run);
  const subagents = subagentGuard(run);
  const told = (tool: string, v: GuardVerdict) => { if (!v.allow) addEvent(task.id, 'guardrail', 'dock', `${tool}: ${v.reason}`, { runId, detail: JSON.stringify({ tool, agent, reason: v.reason }) }); return v; };
  const judged = async (tool: string, toolInput: Record<string, unknown>, counted: boolean): Promise<GuardVerdict> => {
    const own = await inThePrivateNetwork(at, tool, toolInput, (counted ? subagents(tool, toolInput) : null) ?? guard(at, tool, toolInput));
    if (own.host || own.page || own.search !== undefined) return told(tool, await askedReach(run, own, tool, holdMs));
    await holding.get(run);
    if (run.outcome.asks.length && tool !== NETWORK_ASK) return told(tool, { allow: false, reason: m().ask.pending(subjectsOf(run.outcome.asks)) });
    if (!own.allow || !counted) return told(tool, own);
    const plugin = await toolAllowed({ tool: tool.replace(DUCKDOCK_TOOL, ''), input: toolInput, agent, who: 'task', project_id: task.project_id, task_id: task.id });
    return told(tool, plugin.allow ? await permitted(run, tool, toolInput, holdMs) : plugin);
  };
  const denials = denialCount();
  return async (tool, toolInput, counted) => {
    if (tool === MALFORMED_CALL) return malformedVerdict(repeats, toolInput, told);
    if (SHELL_TOOLS.has(tool) && typeof toolInput.command === 'string') run.outcome.lastShell = toolInput.command;
    if (run.outcome.pausedFor.length) return { allow: false, reason: m().denialsPaused };
    const parked = counted ? spentOut(run) : '';
    if (parked) return told(tool, { allow: false, reason: parked, end: parked });
    const verdict = await judged(tool, toolInput, counted);
    if (!counted || run.outcome.asks.length) return verdict;
    if (verdict.allow) { denials.allowed(); return verdict; }
    const paused = denials.denied(`${tool} ${summarize(toolInput)} — ${verdict.reason ?? m().deniedByPolicy}`);
    if (!paused) return verdict;
    if (nobodyToAsk(run)) { const ended = m().unattendedRefused(paused.join('\n')); return { allow: false, reason: ended, end: ended }; }
    run.outcome.pausedFor = paused;
    asked(run, 'pause', paused.join('\n'), { effect: 'ask', risk: '', patterns: null, rule: null });
    return { allow: false, reason: `${verdict.reason ?? m().deniedByPolicy}\n\n${m().denialsPaused}` };
  };
}

export function spentOut(run: AgentRun): string {
  if (run.parked) return run.parked;
  setRunSpent(run.state.runId, run.spend.total());
  const crossed = overBudget(getProject(run.at.project.id) ?? run.at.project, run.task);
  if (crossed) { run.parked = crossed; return crossed; }
  const connection = run.connectionId ? getConnection(run.connectionId) : undefined;
  const spent = connection ? connectionBudgetSpent(connection) : '';
  if (spent) { run.parked = spent; run.refused = spent; run.refusedFor = BUDGET_FAILURE; }
  return spent;
}

const runRepeats = new WeakMap<AgentRun, RepeatGuard>();
function repeatsOf(run: AgentRun): RepeatGuard {
  const known = runRepeats.get(run);
  if (known) return known;
  const made = repeatGuard((tool, times) => addEvent(run.task.id, 'guardrail', 'dock', m().repeatNote(tool, times), { runId: run.state.runId, detail: JSON.stringify({ tool, agent: run.at.stage.name, repeat: times }) }));
  runRepeats.set(run, made);
  return made;
}
const joined = (verdicts: AfterVerdict[]): AfterVerdict => {
  const note = verdicts.map((one) => one.note ?? '').filter(Boolean).join('\n\n');
  const end = verdicts.find((one) => one.end)?.end;
  return { ...(note ? { note } : {}), ...(end ? { end } : {}) };
};
export function afterOf(run: AgentRun): NonNullable<RunSpec['after']> {
  const failures = failureStreak((tool, times) => addEvent(run.task.id, 'guardrail', 'dock', m().failuresNote(tool, times), { runId: run.state.runId, detail: JSON.stringify({ tool, agent: run.at.stage.name, failures: times }) }));
  const repeats = repeatsOf(run);
  return (outcome) => {
    const repeat = repeats.check(outcome.tool, outcome.input, outcome.output);
    return joined([failures.check(outcome), { ...(repeat.note ? { note: repeat.note } : {}), ...(repeat.stop?.end ? { end: repeat.stop.end } : {}) }]);
  };
}

export const runPorts = (run: AgentRun, port: number) => (): number[] => [...(port ? [port] : []), ...runningPorts(run.task.id)()];

const ALWAYS_NEEDED: RuntimeNeed[] = ['guard', 'turnLimit', 'subagentLimit'];
const budgeted = (run: AgentRun) => run.at.project.task_budget_tokens > 0 || run.at.project.daily_budget_tokens > 0 || run.at.project.weekly_budget_tokens > 0;
export function needsOf(run: AgentRun): RuntimeNeed[] {
  const when: [RuntimeNeed, boolean][] = [['readOnly', readsOnly(run) && !guardOnly(run)], ['isolation', runIsolated(run)], ['hosts', hostsFor(run) !== null && !guardOnly(run)], ['askPerson', asksForHosts(run)], ['tokens', budgeted(run)]];
  return [...ALWAYS_NEEDED, ...when.filter(([, needed]) => needed).map(([need]) => need)];
}

export function isolationFor(run: AgentRun, scratch: string, runtime: string[]): Pick<RunSpec, 'isolation'> {
  const { project } = run.at;
  if (!runIsolated(run) && !guardOnly(run)) return {};
  const branch = run.inPlace ? null : getTask(run.task.id)?.branch ?? null;
  const local = localReachOf(hostsFor(run));
  const isolation = isolationOf({ worktree: run.worktree, repo: project.repo_path, home: DUCKDOCK_HOME, scratch, readOnly: readsOnly(run), user: homedir(), runtime, branch, local });
  return { isolation: reachesPublic(run) ? { ...isolation, trustStore: true } : isolation };
}
export const REPEAT_NOTE = 3;
export const REPEAT_LIMIT = 20;
const CHANGES_STATE = new Set(fileWriters());
interface Repeat { note?: string; stop?: GuardVerdict }
type RepeatGuard = ReturnType<typeof repeatGuard>;
function repeatGuard(note: (tool: string, times: number) => void) {
  const seen = new Map<string, number>();
  return {
    check(tool: string, input: Record<string, unknown>, result: string): Repeat {
      if (CHANGES_STATE.has(tool)) { seen.clear(); return {}; }
      const key = `${tool} ${JSON.stringify(input)} ${createHash('sha256').update(result).digest('hex')}`;
      const times = (seen.get(key) ?? 0) + 1;
      seen.set(key, times);
      if (times >= REPEAT_LIMIT) return { stop: { allow: false, reason: m().denyRepeat(times), end: m().repeatEnded(tool, times) } };
      if (times !== REPEAT_NOTE) return {};
      note(tool, times);
      return { note: m().repeatWarn(times, REPEAT_LIMIT) };
    },
  };
}

function failureStreak(note: (tool: string, times: number) => void) {
  const streaks = new Map<string, number>();
  return {
    check({ tool, ok }: ToolOutcome): AfterVerdict {
      if (ok) {
        if (CHANGES_STATE.has(tool)) streaks.clear(); else streaks.delete(tool);
        return {};
      }
      const times = (streaks.get(tool) ?? 0) + 1;
      streaks.set(tool, times);
      if (times >= REPEAT_LIMIT) return { end: m().failuresEnded(tool, times) };
      if (times !== REPEAT_NOTE) return {};
      note(tool, times);
      return { note: m().failuresWarn(times, REPEAT_LIMIT) };
    },
  };
}
