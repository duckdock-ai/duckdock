import { isAbsolute, join } from 'node:path';
import { DONE } from '../flows/pipelineCommands.js';
import { m } from '../platform/i18n.js';
import { redacted } from '../platform/redact.js';
import { addressOf, scpParts } from '../services/hostAccess.js';
import {
  PARAM_SWITCH, permissionKey, type BaseModel, type LayerModel, type ProcessAgent, type ProcessExtends, type ProcessModel, type ProcessParam, type ProcessPermission,
  type ProcessPipeline, type ProcessRead, type ProcessStep,
} from './processModel.js';

export type ParamValue = string | ProcessStep[];
export interface LayerOrigins { pipelines: string[]; agents: string[]; permissions: ProcessPermission[]; steps: { pipeline: string; step: string }[]; params: Record<string, ParamValue> }
export interface Resolved { model: ProcessModel; origins: LayerOrigins | null }
export type BaseAt = { kind: 'folder'; path: string } | { kind: 'own'; dir: string };

const PARAM = /\{\{\s*params\.([A-Za-z0-9_-]+)\s*\}\}/g;
const PARAM_MARK = '{{params.';
const POINT = 'point:';
const EXIT = 'exit:';
const OFF = 'off';
const RANGE_MARK = '@';
const GITHUB_REF = 'github:';
const GITHUB_SITE = 'https://github.com/';
const GIT_SUFFIX = /\.git$/;
const ROOT_DIR = '.';
const PATH_LIKE = /[/:]/;

const baseFails = (problem: string): never => { throw new Error(m().processFile.layer.base(problem)); };
const layerFails = (problem: string): never => { throw new Error(m().processFile.layer.layer(problem)); };
const placeholders = (text: string) => [...text.matchAll(PARAM)].map((one) => one[1] ?? '');
const targetsOf = (next: ProcessStep['next']) => Object.values(next ?? {}).flatMap((one) => (Array.isArray(one) ? one : [one]));
const mapNext = (next: ProcessStep['next'], to: (target: string) => string) => (next ? Object.fromEntries(Object.entries(next).map(([outcome, one]) => [outcome, Array.isArray(one) ? one.map(to) : to(one)])) : next);

function mapSettings(settings: ProcessStep['settings'], to: (text: string) => string) {
  return settings ? Object.fromEntries(Object.entries(settings).map(([key, value]) => [key, to(value)])) : settings;
}
const mapStepTexts = (step: ProcessStep, to: (text: string) => string): ProcessStep => ({ ...step, ...(step.note !== undefined ? { note: to(step.note) } : {}), ...(step.settings ? { settings: mapSettings(step.settings, to) } : {}) });
const mapPipelineTexts = (flow: ProcessPipeline, to: (text: string) => string): ProcessPipeline => ({ ...flow, purpose: to(flow.purpose), steps: flow.steps.map((step) => mapStepTexts(step, to)) });
const mapAgentTexts = (agent: ProcessAgent, to: (text: string) => string): ProcessAgent => ({ ...agent, prompt: to(agent.prompt) });
const mapTexts = <T extends ProcessModel>(model: T, to: (text: string) => string): T => ({ ...model, pipelines: model.pipelines.map((flow) => mapPipelineTexts(flow, to)), agents: model.agents.map((agent) => mapAgentTexts(agent, to)) });

function textsOf(model: ProcessModel): string[] {
  const found: string[] = [];
  mapTexts(model, (text) => { found.push(text); return text; });
  return found;
}

function markedAt(value: unknown, path: string): string | null {
  if (typeof value === 'string') return value.includes(PARAM_MARK) ? path : null;
  if (!value || typeof value !== 'object') return null;
  for (const [key, inner] of Object.entries(value)) {
    const found = markedAt(inner, path ? `${path}.${key}` : key);
    if (found) return found;
  }
  return null;
}

function checkedValues(params: Record<string, ProcessParam>, given: Record<string, ParamValue>): Record<string, ParamValue> {
  for (const [name, value] of Object.entries(given)) {
    const declared = params[name] ?? layerFails(m().processFile.layer.unknownParam(name));
    const fits = declared.type === 'steps' ? Array.isArray(value) : declared.type === 'switch' ? PARAM_SWITCH.some((one) => one === value) : typeof value === 'string';
    if (!fits) layerFails(m().processFile.layer.paramType(name, declared.type));
    if (typeof value === 'string' && redacted(value) !== value) layerFails(m().processFile.layer.secret(name));
  }
  return given;
}

function textValue(params: Record<string, ProcessParam>, given: Record<string, ParamValue>, name: string): string {
  const value = given[name];
  if (typeof value === 'string') return value;
  const declared = params[name];
  return declared?.type === 'text' ? declared.default ?? '' : declared?.type === 'switch' ? declared.default ?? OFF : '';
}

function usedParams(base: BaseModel, params: Record<string, ProcessParam>): Set<string> {
  const used = new Set<string>();
  for (const name of textsOf(base).flatMap(placeholders)) {
    if (params[name]?.type !== 'text' && params[name]?.type !== 'switch') baseFails(m().processFile.layer.unknownPlaceholder(name));
    used.add(name);
  }
  for (const flow of base.pipelines) for (const step of flow.steps) {
    if (step.when !== undefined) { if (params[step.when]?.type !== 'switch') baseFails(m().processFile.layer.whenUnknown(step.name, step.when)); used.add(step.when); }
    for (const target of targetsOf(step.next).filter((one) => one.startsWith(POINT))) {
      const name = target.slice(POINT.length);
      const declared = params[name];
      if (declared?.type !== 'steps') return baseFails(m().processFile.layer.pointUnknown(target));
      if (declared.pipeline !== flow.name || used.has(name)) baseFails(m().processFile.layer.pointMisplaced(name, declared.pipeline));
      used.add(name);
    }
  }
  return used;
}

function checkedBase(base: BaseModel): Record<string, ProcessParam> {
  const params = base.params ?? {};
  if (Object.keys(params).length && base.contract === undefined) baseFails(m().processFile.layer.noContract);
  const used = usedParams(base, params);
  const unused = Object.keys(params).find((name) => !used.has(name));
  if (unused) baseFails(m().processFile.layer.unusedParam(unused));
  const outside = markedAt(mapTexts(base, () => ''), '');
  if (outside) baseFails(m().processFile.layer.paramOutside(outside));
  for (const [name, declared] of Object.entries(params)) if (declared.type === 'steps') stepsOfBase(base, declared, name);
  return params;
}

function stepsOfBase(base: BaseModel, declared: Extract<ProcessParam, { type: 'steps' }>, name: string): string[] {
  const names = base.pipelines.find((flow) => flow.name === declared.pipeline)?.steps.map((step) => step.name) ?? [];
  for (const target of [declared.default ?? DONE, ...Object.values(declared.exits ?? {})]) {
    if (target !== DONE && !names.includes(target)) baseFails(m().processFile.layer.pointTarget(name, target, declared.pipeline));
  }
  return names;
}

function layerSteps(steps: ProcessStep[], declared: Extract<ProcessParam, { type: 'steps' }>, baseNames: string[]): ProcessStep[] {
  const own = steps.map((step) => step.name);
  const clash = own.find((one) => baseNames.includes(one));
  if (clash) layerFails(m().processFile.layer.stepClash(clash, declared.pipeline));
  const exits = declared.exits ?? {};
  return steps.map((step) => ({
    ...step,
    next: mapNext(step.next, (target) => {
      if (target === DONE || own.includes(target)) return target;
      const back = target.startsWith(EXIT) ? exits[target.slice(EXIT.length)] : undefined;
      return back ?? layerFails(m().processFile.layer.badTarget(step.name, target));
    }),
  }));
}

function filledPoints(base: BaseModel, params: Record<string, ProcessParam>, given: Record<string, ParamValue>): { pipelines: ProcessPipeline[]; steps: LayerOrigins['steps'] } {
  const added: LayerOrigins['steps'] = [];
  const pipelines = base.pipelines.map((flow) => {
    const extra: ProcessStep[] = [];
    const steps = flow.steps.map((step) => ({
      ...step,
      next: mapNext(step.next, (target) => {
        if (!target.startsWith(POINT)) return target;
        const name = target.slice(POINT.length);
        const declared = params[name];
        if (declared?.type !== 'steps') return target;
        const value = given[name];
        if (!Array.isArray(value)) return declared.default ?? DONE;
        const filled = layerSteps(value, declared, flow.steps.map((one) => one.name));
        extra.push(...filled);
        added.push(...filled.map((one) => ({ pipeline: flow.name, step: one.name })));
        return filled[0]?.name ?? DONE;
      }),
    }));
    return { ...flow, steps: [...steps, ...extra] };
  });
  return { pipelines, steps: added };
}

function turnedOff(step: ProcessStep, value: (name: string) => string): ProcessStep {
  const { when, ...rest } = step;
  if (when === undefined || value(when) !== OFF) return rest;
  return { ...rest, policy: { ...rest.policy, off: true } };
}

function merged(base: BaseModel, layer: LayerModel, pipelines: ProcessPipeline[]): Pick<ProcessModel, 'pipelines' | 'agents' | 'permissions'> {
  const flowClash = layer.pipelines.find((flow) => pipelines.some((one) => one.name === flow.name));
  if (flowClash) layerFails(m().processFile.layer.pipelineClash(flowClash.name));
  const agentClash = layer.agents.find((agent) => base.agents.some((one) => one.name === agent.name));
  if (agentClash) layerFails(m().processFile.layer.agentClash(agentClash.name));
  const allows = layer.permissions.find((one) => one.effect === 'allow');
  if (allows) layerFails(m().processFile.layer.widens(m().processFile.widen.allows(allows.pattern)));
  const permissions = base.permissions === undefined && layer.permissions.length === 0 ? undefined : [...(base.permissions ?? []), ...layer.permissions];
  return { pipelines: [...pipelines, ...layer.pipelines], agents: [...base.agents, ...layer.agents], permissions };
}

function inRange(base: BaseModel, layer: LayerModel): void {
  const { range } = extendsOf(layer.extends);
  if (base.contract === undefined) layerFails(m().processFile.layer.noContract);
  if (range && base.contract !== undefined && !Bun.semver.satisfies(base.contract, range)) layerFails(m().processFile.layer.contractUnmet(base.contract, range));
}

export function resolveLayer(read: ProcessRead, layer: LayerModel | null): Resolved {
  if (read.kind === 'layer') return baseFails(layer ? m().processFile.layer.baseExtends : m().processFile.layer.isLayer);
  const base = read.base;
  const params = checkedBase(base);
  if (layer) inRange(base, layer);
  const given = layer ? checkedValues(params, layer.params) : {};
  const points = filledPoints(base, params, given);
  const { contract: _contract, params: _params, ...flat } = base;
  const joined: ProcessModel = { ...flat, ...(layer ? merged(base, layer, points.pipelines) : { pipelines: points.pipelines }) };
  for (const name of textsOf(joined).flatMap(placeholders)) if (params[name]?.type !== 'text' && params[name]?.type !== 'switch') layerFails(m().processFile.layer.unknownPlaceholder(name));
  const filled = mapTexts(joined, (text) => text.replace(PARAM, (_whole, name: string) => textValue(params, given, name)));
  const switched = { ...filled, agents: filled.agents.map((agent) => ({ ...agent, prompt: agent.prompt.trimEnd() })), pipelines: filled.pipelines.map((flow) => ({ ...flow, steps: flow.steps.map((step) => turnedOff(step, (name) => textValue(params, given, name))) })) };
  const outside = markedAt(switched, '');
  if (outside) layerFails(m().processFile.layer.paramOutside(outside));
  const origins = layer ? { pipelines: layer.pipelines.map((flow) => flow.name), agents: layer.agents.map((agent) => agent.name), permissions: layer.permissions, steps: points.steps, params: given } : null;
  return { model: switched, origins };
}

function restored(raw: string, now: string, values: (name: string) => string): string {
  const names = placeholders(raw);
  if (!names.length) return now;
  if (now.trimEnd() === raw.replace(PARAM, (_whole, name: string) => values(name)).trimEnd()) return raw;
  return names.reduce((text, name) => { const value = values(name); return value ? text.split(value).join(`{{params.${name}}}`) : text; }, now);
}

function withoutTurnedOff(step: ProcessStep, raw: ProcessStep): ProcessStep {
  if (raw.when === undefined) return step;
  const { off: _off, ...policy } = step.policy ?? {};
  const kept = raw.policy?.off !== undefined ? { ...policy, off: raw.policy.off } : policy;
  const { policy: _policy, ...rest } = step;
  return { ...rest, ...(Object.keys(kept).length ? { policy: kept } : {}), when: raw.when };
}

function baseStep(step: ProcessStep, raw: ProcessStep | undefined, values: (name: string) => string): ProcessStep {
  if (!raw) return step;
  const points = Object.entries(raw.next ?? {}).filter(([, one]) => targetsOf({ one }).some((target) => target.startsWith(POINT)));
  const next = points.length ? { ...step.next, ...Object.fromEntries(points) } : step.next;
  const texts = { ...step, ...(step.note !== undefined && raw.note !== undefined ? { note: restored(raw.note, step.note, values) } : {}) };
  const settings = step.settings ? Object.fromEntries(Object.entries(step.settings).map(([key, value]) => [key, restored(raw.settings?.[key] ?? '', value, values)])) : step.settings;
  return withoutTurnedOff({ ...texts, ...(settings ? { settings } : {}), ...(next ? { next } : {}) }, raw);
}

function basePipeline(flow: ProcessPipeline, raw: ProcessPipeline | undefined, origins: LayerOrigins | null, values: (name: string) => string): ProcessPipeline {
  if (!raw) return flow;
  const layerOwned = new Set((origins?.steps ?? []).filter((one) => one.pipeline === flow.name).map((one) => one.step));
  const steps = flow.steps.filter((step) => !layerOwned.has(step.name)).map((step) => baseStep(step, raw.steps.find((one) => one.name === step.name), values));
  return { ...flow, purpose: restored(raw.purpose, flow.purpose, values), steps };
}

export function baseOf(flat: ProcessModel, base: BaseModel, origins: LayerOrigins | null): BaseModel {
  const params = base.params ?? {};
  const values = (name: string) => textValue(params, origins?.params ?? {}, name);
  const layerKeys = new Set((origins?.permissions ?? []).map(permissionKey));
  const pipelines = flat.pipelines.filter((flow) => !origins?.pipelines.includes(flow.name)).map((flow) => basePipeline(flow, base.pipelines.find((one) => one.name === flow.name), origins, values));
  const agents = flat.agents.filter((agent) => !origins?.agents.includes(agent.name)).map((agent) => {
    const raw = base.agents.find((one) => one.name === agent.name);
    return raw ? { ...agent, prompt: restored(raw.prompt, agent.prompt, values) } : agent;
  });
  const permissions = flat.permissions?.filter((one) => !layerKeys.has(permissionKey(one)));
  return { ...(base.contract !== undefined ? { contract: base.contract } : {}), ...(base.params ? { params: base.params } : {}), ...flat, pipelines, agents, ...(permissions ? { permissions } : {}) };
}

export function extendsOf(given: ProcessExtends): { from: string; dir: string; range: string } {
  if (typeof given !== 'string') return { from: given.from, dir: given.dir ?? ROOT_DIR, range: given.range ?? '' };
  const at = given.lastIndexOf(RANGE_MARK);
  const range = at > 0 ? given.slice(at + 1) : '';
  return range && !PATH_LIKE.test(range) ? { from: given.slice(0, at), dir: ROOT_DIR, range } : { from: given, dir: ROOT_DIR, range: '' };
}

function repoKey(ref: string): string | null {
  const url = ref.startsWith(GITHUB_REF) ? `${GITHUB_SITE}${ref.slice(GITHUB_REF.length)}` : ref;
  const address = addressOf(url);
  if (!address) return null;
  const scp = scpParts(url);
  const path = scp ? scp[2] ?? '' : URL.canParse(url) ? new URL(url).pathname : '';
  return `${address.host}/${path.replace(/^\/+|\/+$/g, '').replace(GIT_SUFFIX, '')}`.toLowerCase();
}

const isRepoRef = (from: string) => from.startsWith(GITHUB_REF) || from.includes('://') || scpParts(from) !== null && !from.startsWith(ROOT_DIR);

export function baseAt(layer: LayerModel, layerFolder: string, ownRemote: string): BaseAt {
  const { from, dir } = extendsOf(layer.extends);
  if (!isRepoRef(from)) return { kind: 'folder', path: join(isAbsolute(from) ? from : join(layerFolder, from), dir) };
  const own = repoKey(ownRemote);
  if (own && repoKey(from) === own) return { kind: 'own', dir };
  return layerFails(m().processFile.layer.notReachable(from));
}
