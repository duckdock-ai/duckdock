import { INTERNET_OFF } from '../../../server/src/agents/internet.shared';
import { soloAgent } from '../../../server/src/shapes/performers.shared';
import type { StepLimits } from '../../../server/src/shapes/pipeline.shared';
import type { Agent, Project, State } from '../platform/api';
import { stepType } from '../platform/api';
import type { Dict } from '../platform/i18n';
import { NavIcon, type IconName } from '../platform/icons';
import { parseSkills } from '../platform/SkillPicker';

export type ReachAgent = Partial<Pick<Agent, 'browser' | 'skills' | 'read_only' | 'internet' | 'subagents'>>;
export const subagentsOf = (step: Step, agent: ReachAgent | undefined): number => step.limits?.subagents ?? agent?.subagents ?? 0;
export interface Reach { tools: { slug: string; name: string }[]; isolated: boolean; hosts: string[] }
export interface Resource { key: string; icon: IconName; short: string; label: string; value: string; warn?: boolean }
interface Step { kind: string; skills?: string[]; limits?: StepLimits }

function hostsOf(project: Pick<Project, 'hosts'>): string[] {
  try { const v: unknown = JSON.parse(project.hosts || '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}
export function reachOf(state: Pick<State, 'tool_servers'>, project?: Pick<Project, 'isolation' | 'hosts'>): Reach | undefined {
  if (!project) return undefined;
  return { tools: state.tool_servers.filter((s) => s.enabled && s.ok).map((s) => ({ slug: s.slug, name: s.name })), isolated: project.isolation !== 'off', hosts: hostsOf(project) };
}

export const readsOnly = (step: Step, agent: ReachAgent | undefined): boolean => stepType(step.kind)?.read_only === true || agent?.read_only === 1 || step.limits?.files === 'read';
export const offline = (step: Step, agent: ReachAgent | undefined): boolean => agent?.internet === INTERNET_OFF || step.limits?.network === 'local';
export const allowedTools = (step: Step, reach: Reach | undefined): Reach['tools'] => {
  const allowed = step.limits?.tools;
  return (reach?.tools ?? []).filter((s) => !allowed || allowed.includes(s.slug));
};
export const stepSkills = (step: Step, agent: ReachAgent | undefined): string[] => [...new Set([...parseSkills(agent?.skills), ...(step.skills ?? [])])];

function network(t: Dict, reach: Reach, local: boolean): Resource {
  const words = t.flow.reach;
  if (local) return { key: 'network', icon: 'globe', short: '0', label: words.network, value: words.networkLocal };
  if (!reach.isolated) return { key: 'network', icon: 'globe', short: words.openShort, label: words.network, value: words.networkOpen, warn: true };
  return { key: 'network', icon: 'globe', short: String(reach.hosts.length), label: words.network, value: reach.hosts.length ? reach.hosts.join(', ') : words.networkLocal };
}

function files(t: Dict, readOnly: boolean): Resource {
  const words = t.flow.reach;
  return readOnly ? { key: 'files', icon: 'lock', short: '', label: words.files, value: words.reads } : { key: 'files', icon: 'edit', short: '', label: words.files, value: words.writes };
}
const counted = (key: string, icon: IconName, label: string, names: string[]): Resource[] => (names.length ? [{ key, icon, short: String(names.length), label, value: names.join(', ') }] : []);

export function stepResources(t: Dict, step: Step, agent: ReachAgent | undefined, reach: Reach | undefined): Resource[] {
  if (!soloAgent(stepType(step.kind)) || !agent) return [];
  const words = t.flow.reach;
  const readOnly = readsOnly(step, agent);
  return [
    files(t, readOnly),
    ...counted('skills', 'star', t.skills.title, stepSkills(step, agent)),
    ...counted('tools', 'tools', words.tools, allowedTools(step, reach).map((s) => s.name)),
    ...(agent.browser && step.limits?.browser !== 'off' ? [{ key: 'browser', icon: 'browser' as const, short: '', label: words.browser, value: words.browserOn }] : []),
    ...(subagentsOf(step, agent) ? [{ key: 'subagents', icon: 'agents' as const, short: String(subagentsOf(step, agent)), label: words.subagents, value: words.subagentsUpTo(subagentsOf(step, agent)) }] : []),
    ...(reach ? [network(t, reach, offline(step, agent))] : []),
    { key: 'knowledge', icon: 'memory', short: '', label: words.knowledge, value: readOnly ? words.knowledgeReads : words.knowledgeWrites },
  ];
}

export function StepChips({ resources }: { resources: Resource[] }) {
  if (!resources.length) return null;
  return (
    <span className="flow-foot">
      {resources.map((r) => <span key={r.key} className={`flow-chip${r.warn ? ' warn' : ''}`} title={`${r.label}: ${r.value}`}><NavIcon name={r.icon} />{r.short}</span>)}
    </span>
  );
}
