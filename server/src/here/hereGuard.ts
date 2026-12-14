import { MALFORMED_CALL, NETWORK_ASK, summarize, type GuardVerdict, type RunSpec } from '../agents/adapters/types.js';
import { DUCKDOCK_TOOL } from '../platform/toolServer.js';
import { getHereSession, getProject, setHereSession, type HereSession } from '../db.js';
import { announce } from '../platform/bus.js';
import { m } from '../platform/i18n.js';
import { run, type Actor } from '../platform/command.js';
import { guard, isolated, type Guarded } from '../flows/policy.js';
import { toolAllowed } from '../flows/extensionPoints.js';
import { allowedHosts } from '../projects/hosts.js';
import { projectUpdate } from '../projects/projectCommands.js';
import { approvalOf, askKindOf, grantedAfter } from './approval.js';
import { allowHostOnce, grantsOf, hostAllowedOnce, keepGrants, waitForAnswer, type Answered } from './hereState.js';

export interface HerePlace { session: HereSession; readOnly: boolean; unreadable: string[]; signal: AbortSignal; actor: Actor; agent: string }

const refusedBy = (answered: Answered, said: string): GuardVerdict => ({ allow: false, reason: answered.note ? m().here.deniedWith(answered.note) : said });

function hostsOf(session: HereSession): string[] | null {
  const project = getProject(session.project_id);
  return project && isolated(project) ? allowedHosts(project) : null;
}

async function askHost(place: HerePlace, host: string, verdict: GuardVerdict): Promise<GuardVerdict> {
  const { session } = place;
  if (hostAllowedOnce(session.id, host)) return { allow: true };
  const answered = await waitForAnswer(session.id, 'host', { tool: NETWORK_ASK, subject: host, input: { host } }, place.signal);
  if (answered.answer === 'deny') return refusedBy(answered, verdict.reason ?? m().here.hostDenied(host));
  if (answered.answer === 'project') run(projectUpdate, { id: session.project_id, hosts: [host] }, place.actor);
  else allowHostOnce(session.id, host);
  return { allow: true };
}

async function approved(place: HerePlace, tool: string, input: Record<string, unknown>): Promise<GuardVerdict> {
  const fresh = getHereSession(place.session.id) ?? place.session;
  const grants = grantsOf(fresh.id, fresh.mode);
  if (approvalOf(grants, tool, input) === 'allow') return { allow: true };
  const kind = askKindOf(tool);
  const answered = await waitForAnswer(fresh.id, kind, { tool, subject: summarize(input), input }, place.signal);
  if (answered.answer === 'deny') return refusedBy(answered, m().here.denied);
  const after = grantedAfter(grants, kind, answered.answer, input);
  keepGrants(fresh.id, after);
  if (after.mode !== grants.mode) {
    setHereSession(fresh.id, { mode: after.mode });
    announce({ type: 'here_session', session_id: fresh.id });
  }
  return { allow: true };
}

export function hereGuard(place: HerePlace): RunSpec['guard'] {
  const at: Guarded = { cwd: place.session.folder, readOnly: place.readOnly, hosts: hostsOf(place.session), unreadable: place.unreadable };
  return async (tool, input, counted) => {
    if (tool === MALFORMED_CALL) return { allow: true };
    const own = guard(at, tool, input);
    if (own.host) return askHost(place, own.host, own);
    if (!own.allow || tool === NETWORK_ASK) return own;
    if (!counted) return { allow: true };
    const plugin = await toolAllowed({ tool: tool.replace(DUCKDOCK_TOOL, ''), input, agent: place.agent, who: 'task', project_id: place.session.project_id, task_id: null });
    if (!plugin.allow) return plugin;
    return place.readOnly ? { allow: true } : approved(place, tool, input);
  };
}
