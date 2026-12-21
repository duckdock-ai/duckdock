import { z } from 'zod';
import { listAgents, listConnections, listPipelines, listPlaces, listServiceConnections, ruleSetList, rulesOf, rulesOfSet, transaction, type Project } from '../db.js';
import { agentCreate, agentUpdate } from '../agents/agentCommands.js';
import { projectStatusesSet } from '../fields/statuses.js';
import { permissionRuleRevoke, permissionRuleSet, permissionRuleUpdate, permissionTemplateApply } from '../flows/permissionCommands.js';
import { PERMISSION_TEMPLATES } from '../shapes/permissionTemplates.shared.js';
import { pipelineGraphSave, pipelineSave, projectPipelineSet } from '../flows/pipelineCommands.js';
import { ruleRemove, ruleSave, ruleSetApply } from '../flows/ruleCommands.js';
import { placeSave } from '../places/placeCommands.js';
import { CommandError, run, type Actor, type Command } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { projectUpdate } from '../projects/projectCommands.js';
import { stableJson } from '../shapes/stableJson.shared.js';
import { permissionKey, type ProcessAgent, type ProcessModel, type ProcessPermission, type ProcessPipeline, type ProcessRule, type ProcessStep } from './processModel.js';
import {
  agentOf, appliedSets, namedPick, namesFor, ownRules, permissionsOf, pipelineOf, pipelinesOf, agentsOf, processOf, projectsUsing, publishedFlow, setNameOf, type Names,
} from './processOf.js';

export const PLAN_AREAS = ['place', 'agent', 'statuses', 'pipeline', 'properties', 'project', 'template', 'rule_set', 'rule', 'permission'] as const;
export type PlanArea = (typeof PLAN_AREAS)[number];
export type PlanAct = 'create' | 'change' | 'remove';
export interface PlanItem { area: PlanArea; name: string; act: PlanAct; widens: string[]; shared: { id: string; name: string }[]; origin?: PlanOrigin }
export type PlanOrigin = 'base' | 'layer' | 'both';
export interface PlanResult { items: PlanItem[]; refused: { item: PlanItem; message: string } | null; unchecked: string[] }
interface PlanStep { item: PlanItem; perform: (actor: Actor) => void }
interface Ctx { project: Project; file: ProcessModel; now: ProcessModel; names: Names; lenient: boolean; unchecked: string[] }

const LIST_SEPARATOR = ',';
const OPEN = 'open';
const OFF = 'off';
const ON = 'on';

export function covers(given: unknown, now: unknown): boolean {
  if (Array.isArray(given)) return Array.isArray(now) && given.length === now.length && given.every((one, at) => covers(one, now[at]));
  if (given && typeof given === 'object') return !!now && typeof now === 'object' && !Array.isArray(now) && Object.entries(given).every(([key, value]) => value === undefined || covers(value, Reflect.get(now, key)));
  return stableJson(given ?? null) === stableJson(now ?? null);
}

function call<I, O>(command: Command<I, O>, input: unknown, actor: Actor): O {
  const output = run(command, input, actor);
  if (output instanceof Promise) throw new Error(m().processFile.notInstant(command.name));
  return output;
}

const item = (area: PlanArea, name: string, act: PlanAct, more: Partial<Pick<PlanItem, 'widens' | 'shared'>> = {}): PlanItem => ({ area, name, act, widens: more.widens ?? [], shared: more.shared ?? [] });
const sharedWith = (ctx: Ctx, kind: 'pipeline' | 'agent', id: string | undefined) => (id ? projectsUsing(kind, id).filter((one) => one.id !== ctx.project.id).map((one) => ({ id: one.id, name: one.name })) : []);

function placeId(name: string | null | undefined): string | null | undefined {
  if (name === undefined || name === null) return name;
  const found = listPlaces().find((one) => one.name === name);
  if (!found) throw new CommandError('invalid', m().processFile.noPlace(name));
  return found.id;
}
function pipelineId(name: string): string {
  const found = listPipelines().find((one) => one.name === name);
  if (!found) throw new CommandError('invalid', m().processFile.noPipeline(name));
  return found.id;
}
const serviceId = (name: string) => listServiceConnections().find((one) => one.name === name)?.id ?? name;

function placeSteps(ctx: Ctx): PlanStep[] {
  return ctx.file.places.flatMap((place) => {
    const row = listPlaces().find((one) => one.name === place.name);
    const settings = row ? readJson(row.settings, z.record(z.string(), z.unknown()), {}) : {};
    if (row && covers(place, { name: row.name, kind: row.kind, settings, idle_minutes: row.idle_minutes })) return [];
    const widens = place.settings.network === OPEN && settings.network !== OPEN ? [m().processFile.widen.placeNetwork] : [];
    return [{ item: item('place', place.name, row ? 'change' : 'create', { widens }), perform: (actor) => { call(placeSave, { ...(row ? { id: row.id } : {}), ...place }, actor); } }];
  });
}

function agentWidens(given: ProcessAgent, now: ProcessAgent | undefined): string[] {
  if (!now) return [];
  const t = m().processFile.widen;
  return [
    ...(given.read_only === false && now.read_only === true ? [t.agentWrites] : []),
    ...(given.internet === OPEN && now.internet !== OPEN ? [t.agentInternet] : []),
    ...(given.browser === true && now.browser === false ? [t.agentBrowser] : []),
    ...(given.subagents !== undefined && now.subagents !== undefined && given.subagents > now.subagents ? [t.agentSubagents] : []),
    ...(given.preset !== undefined && presetRank(given.preset) > presetRank(now.preset ?? '') ? [t.template(given.preset)] : []),
  ];
}

function connectionId(ctx: Ctx, name: string | null | undefined): string | null | undefined {
  if (name === undefined || name === null) return name;
  const found = listConnections().find((one) => one.name === name);
  if (found) return found.id;
  if (!ctx.lenient) throw new CommandError('invalid', m().processFile.noConnection(name));
  return null;
}

const presetRank = (name: string) => PERMISSION_TEMPLATES.findIndex((one) => one === name);
function agentInput(ctx: Ctx, { connection, place, preset: _preset, ...fields }: ProcessAgent) {
  return { ...fields, ...(connection !== undefined ? { connection_id: connectionId(ctx, connection) } : {}), ...(place !== undefined ? { place_id: placeId(place) ?? null } : {}) };
}

function agentSteps(ctx: Ctx): PlanStep[] {
  return ctx.file.agents.flatMap((agent) => {
    const row = listAgents().find((one) => one.name === agent.name);
    const now = row ? agentOf(row, ctx.names) : undefined;
    if (now && covers(agent, now)) return [];
    if (agent.connection && !listConnections().some((one) => one.name === agent.connection)) ctx.unchecked.push(m().processFile.uncheckedConnection(agent.name, agent.connection));
    return [{
      item: item('agent', agent.name, row ? 'change' : 'create', { widens: agentWidens(agent, now), shared: sharedWith(ctx, 'agent', row?.id) }),
      perform: (actor) => {
        if (row) call(agentUpdate, { id: row.id, ...agentInput(ctx, agent) }, actor);
        const id = row ? row.id : call(agentCreate, agentInput(ctx, agent), actor).id;
        if (agent.preset !== undefined) call(permissionTemplateApply, { agent_id: id, template: agent.preset }, actor);
      },
    }];
  });
}

function statusSteps(ctx: Ctx): PlanStep[] {
  const given = ctx.file.statuses;
  if (!given || covers(given, ctx.now.statuses)) return [];
  return [{ item: item('statuses', ctx.project.name, 'change'), perform: (actor) => { call(projectStatusesSet, { project_id: ctx.project.id, statuses: given }, actor); } }];
}

function settingsInput(step: ProcessStep): Record<string, string> | undefined {
  if (!step.settings) return undefined;
  return Object.fromEntries(Object.entries(step.settings).map(([key, value]): [string, string] => {
    const pick = namedPick(step.type, key);
    if (pick === 'pipeline') return [key, value.split(LIST_SEPARATOR).map((one) => pipelineId(one.trim())).join(LIST_SEPARATOR)];
    return [key, pick === 'service' ? serviceId(value) : value];
  }));
}

const stepInput = (step: ProcessStep) => {
  const settings = settingsInput(step);
  return { ...step, ...(settings ? { settings } : {}), ...(step.place !== undefined ? { place: placeId(step.place) ?? '' } : {}) };
};

const calledNames = (flow: ProcessPipeline) => flow.steps.flatMap((step) => Object.entries(step.settings ?? {}).flatMap(([key, value]) => (namedPick(step.type, key) === 'pipeline' ? value.split(LIST_SEPARATOR).map((one) => one.trim()) : [])));
function calleesFirst(flows: ProcessPipeline[]): ProcessPipeline[] {
  const placed: ProcessPipeline[] = [];
  const visit = (flow: ProcessPipeline, path: Set<string>) => {
    if (placed.includes(flow) || path.has(flow.name)) return;
    for (const name of calledNames(flow)) { const callee = flows.find((one) => one.name === name); if (callee) visit(callee, new Set([...path, flow.name])); }
    placed.push(flow);
  };
  for (const flow of flows) visit(flow, new Set());
  return placed;
}

function limitWidens(given: ProcessPipeline, now: ProcessPipeline | undefined): string[] {
  if (!now) return [];
  return given.steps.flatMap((step) => {
    const was = Object.entries(now.steps.find((one) => one.name === step.name)?.limits ?? {});
    const given = new Map(Object.entries(step.limits ?? {}));
    return was.some(([key, value]) => stableJson(value) !== stableJson(given.get(key))) ? [m().processFile.widen.stepLimits(step.name)] : [];
  });
}

function pipelineSteps(ctx: Ctx): PlanStep[] {
  return calleesFirst(ctx.file.pipelines).flatMap((flow) => {
    const row = listPipelines().find((one) => one.name === flow.name);
    const now = ctx.now.pipelines.find((one) => one.name === flow.name) ?? (row ? processOfFlow(ctx, row.id) : undefined);
    const { failure_flow: failure, ...graph } = flow;
    const sameGraph = now && covers(graph, { ...now, failure_flow: undefined });
    const failureStep: PlanStep[] = (now?.failure_flow ?? null) === failure ? [] : [{ item: item('pipeline', flow.name, 'change'), perform: (actor) => { call(pipelineGraphSave, { id: pipelineId(flow.name), failure_flow: failure ? pipelineId(failure) : null }, actor); } }];
    if (sameGraph) return failureStep;
    const save: PlanStep = {
      item: item('pipeline', flow.name, row ? 'change' : 'create', { widens: limitWidens(flow, now), shared: sharedWith(ctx, 'pipeline', row?.id) }),
      perform: (actor) => {
        const id = listPipelines().find((one) => one.name === flow.name)?.id;
        call(pipelineSave, { ...(id ? { id } : {}), name: flow.name, purpose: flow.purpose, ...(flow.max_loops !== undefined ? { max_loops: flow.max_loops } : {}), project_id: ctx.project.id, inputs: flow.inputs, steps: flow.steps.map(stepInput) }, actor);
      },
    };
    return [save, ...failureStep];
  });
}

function processOfFlow(ctx: Ctx, id: string): ProcessPipeline | undefined {
  const flow = publishedFlow(id);
  return flow ? pipelineOf(flow, ctx.names) : undefined;
}

const flowIdsOf = (properties: unknown[]) => properties.map((one) => {
  const read = z.object({ options: z.array(z.object({ flow: z.string().optional() }).loose()) }).loose().safeParse(one);
  if (!read.success) return one;
  return { ...read.data, options: read.data.options.map((option) => (option.flow ? { ...option, flow: pipelineId(option.flow) } : option)) };
});

function propertySteps(ctx: Ctx): PlanStep[] {
  const given = ctx.file.properties;
  if (!given || covers(given, ctx.now.properties)) return [];
  return [{ item: item('properties', ctx.project.name, 'change'), perform: (actor) => { call(projectUpdate, { id: ctx.project.id, properties: flowIdsOf(given) }, actor); } }];
}

const SETTING_KEYS = ['slots', 'archive_days', 'check_command', 'prepare_command', 'isolation', 'agents_start', 'carried', 'commands', 'gate', 'risk_paths', 'task_budget_tokens', 'daily_budget_tokens', 'weekly_budget_tokens'] as const;

const blocks = (gate: unknown) => z.object({ block: z.boolean() }).loose().safeParse(gate).data?.block === true;

function projectWidens(ctx: Ctx): string[] {
  const given = ctx.file.project;
  const now = ctx.now.project;
  const t = m().processFile.widen;
  const added = (given.hosts ?? []).filter((host) => !(now.hosts ?? []).includes(host));
  const fewerRisks = given.risk_paths !== undefined && given.risk_paths.length < (now.risk_paths ?? []).length;
  const unblocked = given.gate !== undefined && blocks(now.gate) && !blocks(given.gate);
  return [
    ...(given.isolation === OFF && now.isolation === ON ? [t.isolationOff] : []),
    ...(added.length ? [t.hostsAdded(added.join(', '))] : []),
    ...(given.agents_start === ON && now.agents_start !== ON ? [t.agentsStart] : []),
    ...(fewerRisks ? [t.riskPaths] : []),
    ...(unblocked ? [t.gateOpened] : []),
  ];
}

function projectInput(ctx: Ctx): Record<string, unknown> {
  const given = ctx.file.project;
  const now = ctx.now.project;
  const changed: Record<string, unknown> = {};
  for (const key of SETTING_KEYS) if (given[key] !== undefined && !covers(given[key], now[key])) changed[key] = given[key];
  if (given.hosts !== undefined && !covers(given.hosts, now.hosts)) Object.assign(changed, { hosts: given.hosts, remove_hosts: (now.hosts ?? []).filter((host) => !given.hosts?.includes(host)) });
  if (given.place !== undefined && given.place !== now.place) changed.place_id = given.place;
  return changed;
}

function projectSteps(ctx: Ctx): PlanStep[] {
  const given = ctx.file.project;
  const changed = projectInput(ctx);
  const settings: PlanStep[] = Object.keys(changed).length ? [{
    item: item('project', ctx.project.name, 'change', { widens: projectWidens(ctx) }),
    perform: (actor) => { call(projectUpdate, { id: ctx.project.id, ...changed, ...('place_id' in changed ? { place_id: placeId(given.place) ?? null } : {}) }, actor); },
  }] : [];
  const pipeline: PlanStep[] = given.pipeline === undefined || given.pipeline === ctx.now.project.pipeline ? [] : [{
    item: item('project', given.pipeline ?? ctx.project.name, 'change'), perform: (actor) => { call(projectPipelineSet, { project_id: ctx.project.id, pipeline: given.pipeline ?? null }, actor); },
  }];
  return [...settings, ...pipeline];
}

function templateSteps(ctx: Ctx): PlanStep[] {
  const given = ctx.file.project.permission_template;
  const now = ctx.now.project.permission_template ?? '';
  if (given === undefined || given === now) return [];
  const rank = (name: string) => PERMISSION_TEMPLATES.findIndex((one) => one === name);
  const widens = rank(given) > rank(now) ? [m().processFile.widen.template(given)] : [];
  return [{ item: item('template', given, 'change', { widens }), perform: (actor) => { call(permissionTemplateApply, { project_id: ctx.project.id, template: given }, actor); } }];
}

function ruleSetId(name: string): string {
  const found = ruleSetList().find((one) => (one.shipped || one.name) === name);
  if (!found) throw new CommandError('invalid', m().processFile.noRuleSet(name));
  return found.id;
}

function ruleSetSteps(ctx: Ctx): { removals: PlanStep[]; additions: PlanStep[] } {
  const given = ctx.file.rule_sets;
  if (!given) return { removals: [], additions: [] };
  const applied = appliedSets(ctx.project);
  const named = applied.map((id) => ({ id, name: setNameOf(id) ?? id }));
  const removals = named.filter((one) => !given.includes(one.name)).map((one): PlanStep => ({
    item: item('rule_set', one.name, 'remove'),
    perform: (actor) => { for (const rule of rulesOf(ctx.project.id).filter((each) => each.from_set === one.id)) call(ruleRemove, { id: rule.id }, actor); },
  }));
  const additions = given.filter((name) => !named.some((one) => one.name === name)).map((name): PlanStep => {
    const decides = ruleSetList().filter((one) => (one.shipped || one.name) === name).some((set) => rulesOfSet(set.id).some((rule) => rule.decides === 1));
    return { item: item('rule_set', name, 'create', { widens: decides ? [m().processFile.widen.decides] : [] }), perform: (actor) => { call(ruleSetApply, { set_id: ruleSetId(name), project_id: ctx.project.id }, actor); } };
  });
  return { removals, additions };
}

function ruleSteps(ctx: Ctx): { removals: PlanStep[]; additions: PlanStep[] } {
  const given = ctx.file.rules;
  if (!given) return { removals: [], additions: [] };
  const pool = ownRules(ctx.project).map((rule) => ({ rule, file: ctx.now.rules?.find((one) => one.name === rule.name) }));
  const additions = given.flatMap((rule: ProcessRule): PlanStep[] => {
    const at = pool.findIndex((one) => one.rule.name === rule.name);
    const found = at >= 0 ? pool.splice(at, 1)[0] : undefined;
    if (found?.file && covers(rule, found.file)) return [];
    const widens = rule.decides && found?.rule.decides !== 1 ? [m().processFile.widen.decides] : [];
    return [{ item: item('rule', rule.name, found ? 'change' : 'create', { widens }), perform: (actor) => { call(ruleSave, { project_id: ctx.project.id, ...(found ? { id: found.rule.id } : {}), ...rule }, actor); } }];
  });
  const removals = pool.map(({ rule }): PlanStep => ({ item: item('rule', rule.name, 'remove'), perform: (actor) => { call(ruleRemove, { id: rule.id }, actor); } }));
  return { removals, additions };
}

export const permissionName = (one: ProcessPermission) => `${one.effect} ${one.kind} ${one.pattern}`;

function scopeId(ctx: Ctx, one: ProcessPermission): string {
  if (one.scope === 'project') return ctx.project.id;
  if (one.scope === 'agent') {
    const agent = listAgents().find((each) => each.name === one.agent);
    if (!agent) throw new CommandError('invalid', m().processFile.noAgent(one.agent ?? ''));
    return agent.id;
  }
  const flow = publishedFlow(pipelineId(one.pipeline ?? ''));
  const stage = flow?.stages.find((each) => each.name === one.step);
  if (!flow || !stage) throw new CommandError('invalid', m().processFile.noStep(one.pipeline ?? '', one.step ?? ''));
  return `${flow.id}/${stage.id}`;
}

function permissionSteps(ctx: Ctx): { removals: PlanStep[]; additions: PlanStep[] } {
  const given = ctx.file.permissions;
  if (!given) return { removals: [], additions: [] };
  const flows = pipelinesOf(ctx.project);
  const pool = permissionsOf(ctx.project, flows, agentsOf(ctx.project, flows));
  const additions = given.flatMap((one): PlanStep[] => {
    const at = pool.findIndex((each) => permissionKey(each.file) === permissionKey(one));
    const found = at >= 0 ? pool.splice(at, 1)[0] : undefined;
    if (found && covers(one, found.file)) return [];
    const widens = one.effect === 'allow' && found?.file.effect !== 'allow' ? [m().processFile.widen.allows(one.pattern)] : [];
    const { scope, pipeline: _pipeline, step: _step, agent: _agent, ...fields } = one;
    return [{
      item: item('permission', permissionName(one), found ? 'change' : 'create', { widens }),
      perform: (actor) => {
        if (found) call(permissionRuleUpdate, { id: found.rule.id, effect: fields.effect, note: fields.note, risk: fields.risk, remember: fields.remember, match: fields.match ?? null }, actor);
        else call(permissionRuleSet, { ...fields, scope, scope_id: scopeId(ctx, one) }, actor);
      },
    }];
  });
  const removals = pool.map(({ rule, file }): PlanStep => ({
    item: item('permission', permissionName(file), 'remove', { widens: file.effect === 'allow' ? [] : [m().processFile.widen.removesLimit(file.pattern)] }),
    perform: (actor) => { call(permissionRuleRevoke, { id: rule.id }, actor); },
  }));
  return { removals, additions };
}

export function planSteps(project: Project, file: ProcessModel, lenient: boolean): { steps: PlanStep[]; unchecked: string[] } {
  const ctx: Ctx = { project, file, now: processOf(project), names: namesFor(project), lenient, unchecked: [] };
  const sets = ruleSetSteps(ctx);
  const rules = ruleSteps(ctx);
  const permissions = permissionSteps(ctx);
  const steps = [
    ...placeSteps(ctx), ...agentSteps(ctx), ...statusSteps(ctx), ...pipelineSteps(ctx), ...propertySteps(ctx), ...projectSteps(ctx), ...templateSteps(ctx),
    ...sets.removals, ...rules.removals, ...permissions.removals, ...sets.additions, ...rules.additions, ...permissions.additions,
  ];
  return { steps, unchecked: ctx.unchecked };
}

const REMOVAL = 0;
const WIDENING = 1;
const OTHER = 2;
const first = (one: PlanItem) => (one.act === 'remove' ? REMOVAL : one.widens.length > 0 ? WIDENING : OTHER);
export const shownItems = (steps: PlanStep[]): PlanItem[] => steps.map((one) => one.item).sort((a, b) => first(a) - first(b));

export function refusedShared(steps: PlanStep[], also: string[]): PlanItem | undefined {
  return steps.map((one) => one.item).find((one) => one.shared.some((project) => !also.includes(project.id)));
}

class Rehearsed extends Error {}

export function carriedOut(steps: PlanStep[], actor: Actor, dry: boolean): PlanResult['refused'] {
  let refused: PlanResult['refused'] = null;
  try {
    transaction(() => {
      for (const step of steps) {
        try { step.perform(actor); } catch (e) {
          if (!(e instanceof CommandError)) throw e;
          refused = { item: step.item, message: e.message };
          throw new Rehearsed();
        }
      }
      if (dry) throw new Rehearsed();
    });
  } catch (e) { if (!(e instanceof Rehearsed)) throw e; }
  return refused;
}
