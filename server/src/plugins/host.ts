import { ends, holds, waits } from '../shapes/stepResult.shared.js';
import { z } from 'zod';
import * as drizzleOrm from 'drizzle-orm';
import * as sqliteCore from 'drizzle-orm/sqlite-core';
import { commandNamed, define, forget, type Command } from '../platform/command.js';
import { addStepRun, addStepType, type StepRun, type StepType } from '../flows/stepRegistry.js';
import { addProduct, addService } from '../services/serviceRegistry.js';
import { getTask, setTask } from '../db.js';
import { addTaskAction, addTaskBadge, addTaskField, pluginFieldId, setPluginFields, type TaskActionSpec, type TaskBadgeSpec, type TaskFieldSpec } from '../fields/taskExtensions.js';
import type { ProductSpec, ServiceSpec } from '../services/services.shared.js';
import type { Plugin, PluginApi, PluginTool } from './plugin.js';
import { registerDocumentParser, type DocumentParser } from '../knowledge/documentParsers.js';
import { TOOL_NAME, addPluginTool, mcpNameOf } from './tools.js';
import { addSettings, readPluginSetting, secretField } from './settings.js';
import { openPluginStore, readStoreSpec } from './store.js';
import { pluginState } from './state.js';
import { GUARDED, OBSERVED, addGuard, addObserver, type GuardShapes, type Guarded, type Observed } from './hooks.js';

export const PLUGIN_SOURCES = ['core', 'folder', 'part'] as const;
export type PluginSource = (typeof PLUGIN_SOURCES)[number];
export const PLUGIN_STATES = ['on', 'off', 'failed'] as const;
export type PluginState = (typeof PLUGIN_STATES)[number];
export interface Mounted {
  id: string;
  name: string;
  version: string;
  source: PluginSource;
  state: PluginState;
  error: string;
  steps: string[];
  performs: string[];
  services: string[];
  commands: string[];
  tools: string[];
  hooks: string[];
  tasks: string[];
  formats: string[];
  settings: boolean;
  store: boolean;
}

export const noParts = (): Pick<Mounted, 'steps' | 'performs' | 'services' | 'commands' | 'tools' | 'hooks' | 'tasks' | 'formats' | 'settings' | 'store'> => ({ steps: [], performs: [], services: [], commands: [], tools: [], hooks: [], tasks: [], formats: [], settings: false, store: false });
const mounted = new Map<string, Mounted>();
const undoing = new Map<string, (() => void)[]>();

export const plugins = (): Mounted[] => [...mounted.values()];
export const pluginNamed = (id: string): Mounted | undefined => mounted.get(id);

const owned = (plugin: Mounted, name: string) => plugin.source === 'core' || name.startsWith(`${plugin.id}.`);

function apiOf(plugin: Mounted, undo: (() => void)[]): PluginApi {
  const own = (what: string, name: string) => { if (!owned(plugin, name)) throw new Error(`the ${what} "${name}" must start with "${plugin.id}."`); };
  const perform = (kind: string, run: StepRun) => {
    if (plugin.source !== 'core' && !plugin.steps.includes(kind)) throw new Error(`the step type "${kind}" belongs to another plugin`);
    undo.push(addStepRun(kind, run));
    plugin.performs.push(kind);
  };
  return {
    id: plugin.id,
    z,
    ends,
    holds,
    waits,
    drizzle: drizzleOrm,
    sqlite: sqliteCore,
    step(type: StepType, run?: StepRun) {
      own('step type', type.id);
      undo.push(addStepType(type));
      plugin.steps.push(type.id);
      if (run) perform(type.id, run);
    },
    perform,
    service(spec: ServiceSpec) {
      own('service', spec.id);
      undo.push(addService(spec));
      plugin.services.push(spec.id);
    },
    product(spec: ProductSpec) {
      own('product', spec.id);
      undo.push(addProduct(spec));
      plugin.services.push(spec.id);
    },
    command<I, O>(command: Command<I, O>) {
      own('command', command.name);
      if (!(command.input instanceof z.ZodType)) throw new Error(`the input of the command "${command.name}" must be a shape made with api.z`);
      if (commandNamed(command.name)) throw new Error(`the command "${command.name}" is already registered`);
      define(command);
      undo.push(() => forget(command.name));
      plugin.commands.push(command.name);
      return command;
    },
    tool<I extends Record<string, unknown>, O>(tool: PluginTool<I, O>) {
      if (!TOOL_NAME.test(tool.name)) throw new Error(`the tool name "${tool.name}" must be lowercase letters, digits and _`);
      if (!(tool.input instanceof z.ZodObject)) throw new Error(`the input of the tool "${tool.name}" must be an object made with api.z.object`);
      const name = `${plugin.id}.${tool.name}`;
      if (commandNamed(name)) throw new Error(`the command "${name}" is already registered`);
      define({ name, effect: tool.effect, description: tool.description, input: tool.input, run: (input, actor) => tool.run(input as I, actor) });
      undo.push(() => forget(name));
      undo.push(addPluginTool({ mcpName: mcpNameOf(plugin.id, tool.name), command: name, input: tool.input, audience: tool.for, ...(tool.roles ? { roles: tool.roles } : {}) }));
      plugin.tools.push(name);
    },
    taskField(spec: TaskFieldSpec) {
      undo.push(addTaskField(plugin.id, spec));
      plugin.tasks.push(`field ${spec.id}`);
    },
    setTaskField(taskId: string, id: string, value: unknown) {
      if (!getTask(taskId)) throw new Error(`no task "${taskId}"`);
      setPluginFields(taskId, { [pluginFieldId(plugin.id, id)]: value });
      setTask(taskId, {});
    },
    taskAction(spec: TaskActionSpec) {
      if (!owned(plugin, spec.command)) throw new Error(`the task action "${spec.id}" may run only a command of this plugin, not "${spec.command}"`);
      undo.push(addTaskAction(plugin.id, spec));
      plugin.tasks.push(`action ${spec.id}`);
    },
    taskBadge(spec: TaskBadgeSpec) {
      undo.push(addTaskBadge(plugin.id, spec));
      plugin.tasks.push(`badge ${spec.id}`);
    },
    documentParser(spec: DocumentParser) {
      undo.push(registerDocumentParser({ ...spec, id: `${plugin.id}.${spec.id}` }));
      plugin.formats.push(...spec.extensions);
    },
    on(event: Observed, observer: (payload: Record<string, unknown>) => unknown) {
      if (!OBSERVED.includes(event)) throw new Error(`there is no event "${String(event)}"; known: ${OBSERVED.join(', ')}`);
      undo.push(addObserver(plugin.id, event, (payload) => observer(payload as Record<string, unknown>)));
      plugin.hooks.push(event);
    },
    guard<K extends Guarded>(event: K, policy: GuardShapes[K]) {
      if (!GUARDED.includes(event)) throw new Error(`there is no guarded event "${String(event)}"; known: ${GUARDED.join(', ')}`);
      undo.push(addGuard(plugin.id, event, policy));
      plugin.hooks.push(`${event} (guard)`);
    },
    settings(schema: z.ZodObject) {
      if (!(schema instanceof z.ZodObject)) throw new Error('settings must be an object made with api.z.object');
      undo.push(addSettings(plugin.id, schema));
      plugin.settings = true;
    },
    setting: (key: string) => readPluginSetting(plugin.id, key),
    secret: secretField,
    store(spec) {
      const opened = openPluginStore(plugin.id, readStoreSpec(spec));
      undo.push(opened.close);
      plugin.store = true;
      return opened.db;
    },
    state: (namespace) => pluginState(plugin.id, namespace),
  };
}

const rollBack = (undo: (() => void)[]) => { for (const one of undo.reverse()) one(); };

export function mount(plugin: Plugin, source: PluginSource): Mounted {
  const before = mounted.get(plugin.id);
  if (before?.state === 'on') throw new Error(`the plugin "${plugin.id}" is already on`);
  const record: Mounted = { id: plugin.id, name: plugin.name ?? plugin.id, version: plugin.version ?? '', source, state: 'on', error: '', ...noParts() };
  const undo: (() => void)[] = [];
  try {
    plugin.register(apiOf(record, undo));
    undoing.set(plugin.id, undo);
  } catch (e) {
    rollBack(undo);
    if (source === 'core') throw e;
    Object.assign(record, { state: 'failed', error: e instanceof Error ? e.message : String(e), ...noParts() });
  }
  mounted.set(plugin.id, record);
  return record;
}

export function unmount(id: string): void {
  const record = mounted.get(id);
  if (!record || record.source === 'core') return;
  rollBack(undoing.get(id) ?? []);
  undoing.delete(id);
  mounted.set(id, { ...record, state: 'off', ...noParts() });
}

export function drop(id: string): void {
  unmount(id);
  if (mounted.get(id)?.source === 'folder') mounted.delete(id);
}

export function note(record: Mounted): void {
  if (mounted.get(record.id)?.state !== 'on') mounted.set(record.id, record);
}
