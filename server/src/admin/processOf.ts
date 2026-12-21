import { z } from 'zod';
import {
  getPipeline, getRuleSet, listAgents, listConnections, listPlaces, listProjects, listServiceConnections, listTasks, livePermissionRules, rulesOf, END, START,
  type Agent, type PermissionRule, type Pipeline, type Project, type Rule, type Stage,
  templateRulesOf,
} from '../db.js';
import { defaultProperties, parseProperties, type Property } from '../fields/properties.js';
import { projectStatuses } from '../fields/statuses.js';
import { flowOf } from '../flows/flow.js';
import { DONE } from '../flows/pipelineCommands.js';
import { ruleInput } from '../flows/rules.js';
import { stepType } from '../flows/steps.js';
import { readJson } from '../platform/stored.js';
import { carriedOf } from '../projects/carried.js';
import { allowedHosts } from '../projects/hosts.js';
import { commandsOf } from '../projects/namedCommands.js';
import { projectGateShape } from '../projects/projectGate.js';
import { riskPathsOf } from '../projects/riskPaths.js';
import { checksOf, COMBINE } from '../shapes/condition.shared.js';
import { INTERNET } from '../agents/internet.shared.js';
import { EFFORT_LEVELS } from '../platform/effort.shared.js';
import { ISOLATION } from '../shapes/isolation.shared.js';
import { PERMISSION_TEMPLATES } from '../shapes/permissionTemplates.shared.js';
import { shownNameKey } from '../platform/names.shared.js';
import { TASK_AGENT } from '../shapes/steps.shared.js';
import type { ProcessAgent, ProcessModel, ProcessPermission, ProcessPipeline, ProcessPlace, ProcessProject, ProcessRule, ProcessStep } from './processModel.js';

const LIST_SEPARATOR = ',';
const NAMED_PICKS = ['pipeline', 'service'] as const;
type NamedPick = (typeof NAMED_PICKS)[number];

export const publishedFlow = (id: string): Pipeline | undefined => flowOf({ pipeline_id: id, run_id: null });
const listed = (value: string) => value.split(LIST_SEPARATOR).map((one) => one.trim()).filter(Boolean);
const isText = (value: string | null | undefined): value is string => typeof value === 'string' && value.length > 0;
const byName = <T extends { name: string }>(list: T[]) => [...list].sort((a, b) => a.name.localeCompare(b.name));

export const namedPick = (kind: string, setting: string): NamedPick | undefined => {
  const pick = stepType(kind)?.settings?.find((one) => one.id === setting)?.pick;
  return NAMED_PICKS.find((one) => one === pick);
};
const calledIds = (stages: Stage[]) => stages.flatMap((stage) => Object.entries(stage.settings ?? {}).flatMap(([key, value]) => (namedPick(stage.kind, key) === 'pipeline' ? listed(value) : [])));
const propertyFlows = (properties: Property[]) => properties.flatMap((one) => (one.options ?? []).map((option) => option.flow).filter(isText));
const ownProperties = (project: Project): Property[] => (project.properties ? parseProperties(project.properties) : defaultProperties());

const importedFlows = (project: Project): string[] => readJson(project.process_pipelines, z.array(z.string()), []);

export function pipelinesOf(project: Project): Pipeline[] {
  const tasks = listTasks().filter((task) => task.project_id === project.id);
  const queue = [project.pipeline_id, ...importedFlows(project), ...tasks.map((task) => task.pipeline_id), ...propertyFlows(ownProperties(project))].filter(isText);
  const found = new Map<string, Pipeline>();
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    const flow = found.has(id) ? undefined : publishedFlow(id);
    if (!flow) continue;
    found.set(id, flow);
    queue.push(...calledIds(flow.stages), ...[getPipeline(id)?.failure_flow_id].filter(isText));
  }
  return [...found.values()];
}

export function agentsOf(project: Project, pipelines = pipelinesOf(project)): Agent[] {
  const ids = new Set([...pipelines.flatMap((flow) => flow.stages.map((stage) => stage.agent_id)), ...listTasks().filter((task) => task.project_id === project.id).map((task) => task.agent_id)].filter(isText));
  return listAgents().filter((agent) => ids.has(agent.id) && agent.id !== TASK_AGENT);
}

export const projectsUsing = (kind: 'pipeline' | 'agent', id: string): Project[] =>
  listProjects().filter((other) => {
    const flows = pipelinesOf(other);
    return (kind === 'pipeline' ? flows.map((flow) => flow.id) : agentsOf(other, flows).map((agent) => agent.id)).includes(id);
  });

export interface Names { agent: (id: string) => string; place: (id: string | null | undefined) => string | null; pipeline: (id: string | null | undefined) => string | null; service: (id: string) => string; status: (id: string) => string }
export function namesFor(project: Project): Names {
  const agents = new Map(listAgents().map((one) => [one.id, one.name]));
  const places = new Map(listPlaces().map((one) => [one.id, one.name]));
  const services = new Map(listServiceConnections().map((one) => [one.id, one.name]));
  const statuses = new Map(projectStatuses(project).map((one) => [one.id, one.name]));
  return {
    agent: (id) => agents.get(id) ?? id,
    place: (id) => (id ? places.get(id) ?? id : null),
    pipeline: (id) => (id ? getPipeline(id)?.name ?? id : null),
    service: (id) => services.get(id) ?? id,
    status: (id) => statuses.get(id) ?? id,
  };
}

function settingsOf(stage: Stage, names: Names): Record<string, string> | undefined {
  const shown = new Set(Object.keys(stage.settings ?? {}).filter((key) => namedPick(stage.kind, key)).map(shownNameKey));
  const entries = Object.entries(stage.settings ?? {}).filter(([key]) => !shown.has(key)).map(([key, value]): [string, string] => {
    const pick = namedPick(stage.kind, key);
    if (pick === 'pipeline') return [key, listed(value).map((id) => names.pipeline(id) ?? id).join(LIST_SEPARATOR)];
    return [key, pick === 'service' ? names.service(value) : value];
  });
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function nextOf(stage: Stage, flow: Pipeline): ProcessStep['next'] {
  const named = (id: string) => (id === END ? DONE : flow.stages.find((one) => one.id === id)?.name ?? id);
  const next: Record<string, string[]> = {};
  for (const edge of flow.edges.filter((one) => one.from === stage.id)) next[edge.on] = [...(next[edge.on] ?? []), named(edge.to)];
  const entries = Object.entries(next).map(([on, targets]): [string, string | string[]] => [on, targets.length === 1 && targets[0] !== undefined ? targets[0] : targets]);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function stepOf(stage: Stage, flow: Pipeline, names: Names): ProcessStep {
  const settings = settingsOf(stage, names);
  const next = nextOf(stage, flow);
  return {
    name: stage.name, type: stage.kind,
    ...(stage.agent_id ? { agent: stage.agent_id === TASK_AGENT ? TASK_AGENT : names.agent(stage.agent_id) } : {}),
    ...(stage.skills?.length ? { skills: stage.skills } : {}),
    ...(settings ? { settings } : {}),
    ...(stage.note ? { note: stage.note } : {}),
    ...(stage.note_shown ? { note_shown: true } : {}),
    ...(stage.place ? { place: names.place(stage.place) ?? stage.place } : {}),
    ...(stage.status ? { status: names.status(stage.status) } : {}),
    ...(stage.policy ? { policy: { ...stage.policy } } : {}),
    ...(stage.limits ? { limits: { ...stage.limits } } : {}),
    ...(next ? { next } : {}),
  };
}

function entryFirst(flow: Pipeline): Stage[] {
  const entry = flow.edges.find((edge) => edge.from === START)?.to;
  return [...flow.stages.filter((one) => one.id === entry), ...flow.stages.filter((one) => one.id !== entry)];
}

export const pipelineOf = (flow: Pipeline, names: Names): ProcessPipeline => ({
  name: flow.name, purpose: flow.purpose, max_loops: flow.max_loops, failure_flow: names.pipeline(getPipeline(flow.id)?.failure_flow_id),
  inputs: getPipeline(flow.id)?.inputs ?? null, steps: entryFirst(flow).map((stage) => stepOf(stage, flow, names)),
});

const flagged = (value: number) => value === 1;
const known = <T extends string>(list: readonly T[], value: string): T | undefined => list.find((one) => one === value);
const EFFORTS = ['', ...EFFORT_LEVELS] as const;
export const agentOf = (agent: Agent, names: Names): ProcessAgent => ({
  name: agent.name, about: agent.about, role: agent.role, runtime: agent.runtime, model: agent.model, effort: known(EFFORTS, agent.effort),
  read_only: flagged(agent.read_only), browser: flagged(agent.browser), internet: known(INTERNET, agent.internet), subagents: agent.subagents,
  skills: readJson(agent.skills, z.array(z.string()), []), max_turns: agent.max_turns, look: agent.look,
  connection: agent.connection_id ? listConnections().find((one) => one.id === agent.connection_id)?.name ?? null : null,
  place: names.place(agent.place_id), prompt: agent.prompt.trimEnd(),
  preset: known(PERMISSION_TEMPLATES, templateRulesOf('agent', agent.id).find((rule) => known(PERMISSION_TEMPLATES, rule.template))?.template ?? ''),
});

function projectPart(project: Project, names: Names): ProcessProject {
  const gate = readJson(project.gate, projectGateShape.nullable(), null);
  return {
    slots: project.slots, archive_days: project.archive_days, check_command: project.check_command, prepare_command: project.prepare_command,
    isolation: known(ISOLATION, project.isolation), agents_start: known(ISOLATION, project.agents_start), hosts: allowedHosts(project), carried: carriedOf(project), commands: commandsOf(project),
    ...(gate ? { gate } : {}), risk_paths: riskPathsOf(project.risk_paths),
    task_budget_tokens: project.task_budget_tokens, daily_budget_tokens: project.daily_budget_tokens, weekly_budget_tokens: project.weekly_budget_tokens,
    place: names.place(project.place_id), pipeline: names.pipeline(project.pipeline_id), permission_template: known(PERMISSION_TEMPLATES, project.permission_template),
  };
}

const ruleOf = (rule: Rule): ProcessRule => ({ name: rule.name, event: rule.event, checks: checksOf(rule.checks), combine: known(COMBINE, rule.combine) ?? 'all', command: rule.command, input: ruleInput(rule), decides: rule.decides === 1, off: rule.off === 1 });
export const setNameOf = (setId: string): string | undefined => { const set = getRuleSet(setId); return set ? set.shipped || set.name : undefined; };
export const ownRules = (project: Project): Rule[] => rulesOf(project.id).filter((rule) => !rule.from_set && !rule.set_id);
export const appliedSets = (project: Project): string[] => [...new Set(rulesOf(project.id).map((rule) => rule.from_set).filter(isText))];

export interface Scoped { rule: PermissionRule; file: ProcessPermission }
function permissionTarget(rule: PermissionRule, project: Project, flows: Pipeline[], agents: Agent[]): Pick<ProcessPermission, 'pipeline' | 'step' | 'agent'> | null {
  if (rule.scope === 'project') return rule.scope_id === project.id ? {} : null;
  if (rule.scope === 'agent') { const agent = agents.find((one) => one.id === rule.scope_id); return agent ? { agent: agent.name } : null; }
  if (rule.scope !== 'step') return null;
  const [flowId, stageId] = rule.scope_id.split('/');
  const flow = flows.find((one) => one.id === flowId);
  const stage = flow?.stages.find((one) => one.id === stageId);
  return flow && stage ? { pipeline: flow.name, step: stage.name } : null;
}

export function permissionsOf(project: Project, flows: Pipeline[], agents: Agent[]): Scoped[] {
  return livePermissionRules().filter((rule) => rule.origin !== 'template' && rule.once === 0).flatMap((rule) => {
    const target = permissionTarget(rule, project, flows, agents);
    if (!target) return [];
    const match = readJson(rule.match, z.unknown(), null);
    const scope = rule.scope === 'project' || rule.scope === 'step' || rule.scope === 'agent' ? rule.scope : 'project';
    return [{ rule, file: { kind: rule.kind, pattern: rule.pattern, effect: rule.effect, place: rule.place, ...(match ? { match } : {}), scope, ...target, note: rule.note, risk: rule.risk, remember: rule.remember === 1 } }];
  });
}

function placesOf(project: Project, flows: Pipeline[], agents: Agent[]): ProcessPlace[] {
  const ids = new Set([project.place_id, ...flows.flatMap((flow) => flow.stages.map((stage) => stage.place)), ...agents.map((agent) => agent.place_id)].filter(isText));
  return byName(listPlaces().filter((place) => ids.has(place.id)).map((place) => ({ name: place.name, kind: place.kind, settings: readJson(place.settings, z.record(z.string(), z.unknown()), {}), idle_minutes: place.idle_minutes })));
}

const propertiesOf = (project: Project, names: Names) => ownProperties(project).map((one) => ({ ...one, ...(one.options ? { options: one.options.map((option) => ({ ...option, ...(option.flow ? { flow: names.pipeline(option.flow) ?? option.flow } : {}) })) } : {}) }));

export function processOf(project: Project): ProcessModel {
  const names = namesFor(project);
  const flows = pipelinesOf(project);
  const agents = agentsOf(project, flows);
  return {
    project: projectPart(project, names),
    statuses: projectStatuses(project).map(({ id, name, color, state }) => ({ id, name, color, state })),
    properties: propertiesOf(project, names),
    pipelines: byName(flows.map((flow) => pipelineOf(flow, names))),
    places: placesOf(project, flows, agents),
    rule_sets: appliedSets(project).map((id) => setNameOf(id)).filter(isText),
    rules: ownRules(project).map(ruleOf),
    permissions: permissionsOf(project, flows, agents).map((one) => one.file),
    agents: byName(agents.map((agent) => agentOf(agent, names))),
  };
}
