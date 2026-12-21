import { MALFORMED_CALL, NETWORK_ASK, type GuardVerdict, type Isolation, type RunSpec } from '../agents/adapters/types.js';
import { DUCKDOCK_TOOL } from '../platform/toolServer.js';
import { getAsk, getHereSession, getProject, templateRulesOf, type HereMode, type HereSession } from '../db.js';
import { m } from '../platform/i18n.js';
import { personOf, type Actor } from '../platform/command.js';
import { guard, isolated, type Guarded } from '../flows/policy.js';
import { toolAllowed } from '../flows/extensionPoints.js';
import { openAsk, personKey } from '../flows/asks.js';
import { decide, type Decision, type Scoped } from '../flows/permissions.js';
import { actionsOf, type Action } from '../flows/permissionActions.js';
import { anyRule, readOnlyRules, replaceTemplateRules, SESSION_MODE_TEMPLATE, type TemplateRule } from '../flows/permissionTemplates.js';
import { allowedHosts } from '../projects/hosts.js';
import { waitForAnswer } from './hereState.js';

export interface HerePlace { session: HereSession; readOnly: boolean; isolation: Isolation | undefined; signal: AbortSignal; actor: Actor; agent: string }

const askEverything = (kinds: string[]): TemplateRule[] => [...kinds.map((kind) => anyRule(kind, 'ask', 'riskSessionAsks')), ...readOnlyRules()];
const MODE_RULES: Record<HereMode, () => TemplateRule[]> = { ask: () => askEverything(['command', 'edit', 'tool']), edits: () => askEverything(['command', 'tool']), all: () => [] };

export function keepModeRules(session: Pick<HereSession, 'id' | 'mode'>, by: string): void {
  const wanted = `${SESSION_MODE_TEMPLATE}${session.mode}`;
  const rules = MODE_RULES[session.mode]();
  const current = templateRulesOf('session', session.id)[0]?.template;
  if (rules.length ? current !== wanted : current !== undefined) replaceTemplateRules({ scope: 'session', id: session.id }, wanted, rules, by);
}

export function hostsOf(session: HereSession): string[] | null {
  const project = getProject(session.project_id);
  return project && isolated(project) ? allowedHosts(project) : null;
}
const scopedOf = (place: HerePlace): Scoped => ({ project: place.session.project_id, person: personKey(personOf(place.actor)?.id), step: '', agent: '', task: '', session: place.session.id });

async function asked(place: HerePlace, action: Action & { tool: string; input: Record<string, unknown> }, decision: Extract<Decision, { effect: 'ask' }>): Promise<GuardVerdict> {
  const { session } = place;
  const ask = openAsk({
    kind: action.kind, asker: 'here', subject: action.subject, tool: action.tool, input: action.input, risk: decision.risk, why: action.why, place: session.folder,
    project_id: session.project_id, session_id: session.id, agent: place.agent, person: personOf(place.actor)?.id ?? null, patterns: decision.patterns, cause_rule_id: decision.rule,
  });
  const settled = await waitForAnswer(session.id, ask.id, place.signal);
  const now = getAsk(ask.id);
  if (settled === 'parked' || now?.status !== 'answered') return { allow: false, reason: m().ask.nobodyHere };
  if (now.choice !== 'refuse') return { allow: true };
  return { allow: false, reason: now.note ? m().here.deniedWith(now.note) : m().here.denied };
}

async function judged(place: HerePlace, action: Action, tool: string, input: Record<string, unknown>): Promise<GuardVerdict> {
  const decision = decide({ kind: action.kind, subject: action.subject, where: { folder: place.session.folder, boxed: false }, scoped: scopedOf(place) });
  if (decision.effect === 'deny') return { allow: false, reason: decision.reason };
  if (decision.effect === 'allow') return { allow: true };
  return asked(place, { ...action, tool, input }, decision);
}

async function approved(place: HerePlace, tool: string, input: Record<string, unknown>): Promise<GuardVerdict> {
  const fresh = getHereSession(place.session.id) ?? place.session;
  keepModeRules(fresh, place.agent);
  for (const action of actionsOf(tool, input, fresh.folder)) {
    const verdict = await judged({ ...place, session: fresh }, action, tool, input);
    if (!verdict.allow) return verdict;
  }
  return { allow: true };
}

export function hereGuard(place: HerePlace): RunSpec['guard'] {
  const at: Guarded = { cwd: place.session.folder, readOnly: place.readOnly, hosts: hostsOf(place.session), unreadable: place.isolation?.denyRead ?? [], ...(place.isolation?.shut ? { shut: place.isolation.shut } : {}) };
  return async (tool, input, counted) => {
    if (tool === MALFORMED_CALL) return { allow: true };
    const own = guard(at, tool, input);
    if (own.host) return judged(place, { kind: 'host', subject: own.host, why: '' }, NETWORK_ASK, { host: own.host });
    if (own.page) return judged(place, { kind: 'page', subject: own.page.host, why: '' }, tool, input);
    if (own.search !== undefined) return judged(place, { kind: 'search', subject: own.search, why: '' }, tool, input);
    if (!own.allow || tool === NETWORK_ASK) return own;
    if (!counted) return { allow: true };
    const plugin = await toolAllowed({ tool: tool.replace(DUCKDOCK_TOOL, ''), input, agent: place.agent, who: 'task', project_id: place.session.project_id, task_id: null });
    if (!plugin.allow) return plugin;
    return place.readOnly ? { allow: true } : approved(place, tool, input);
  };
}
