import type { ends, holds, waits } from '../shapes/stepResult.shared.js';
import type { z } from 'zod';
import type { Actor, Command, Effect } from '../platform/command.js';
import type { RunRole } from '../knowledge/memory.js';
import type { ToolAudience } from './tools.js';
import type { GuardShapes, Guarded, Observed } from './hooks.js';
import type * as drizzleOrm from 'drizzle-orm';
import type * as sqliteCore from 'drizzle-orm/sqlite-core';
import type { PluginDb } from './store.js';
import type { PluginState } from './state.js';
import type { StepRun, StepType } from '../flows/stepRegistry.js';
import type { ProductSpec, ServiceSpec } from '../services/services.shared.js';
import type { TaskActionSpec, TaskBadgeSpec, TaskFieldSpec } from '../fields/taskExtensions.js';
import type { DocumentParser } from '../knowledge/documentParsers.js';

export const PLUGIN_API = 1;

export interface PluginTool<I extends Record<string, unknown>, O> {
  name: string;
  description: string;
  input: z.ZodObject;
  effect: Effect;
  for: ToolAudience;
  roles?: RunRole[];
  run: (input: I, actor: Actor) => O | Promise<O>;
}

export interface PluginApi {
  readonly id: string;
  readonly z: typeof z;
  readonly ends: typeof ends;
  readonly holds: typeof holds;
  readonly waits: typeof waits;
  readonly drizzle: typeof drizzleOrm;
  readonly sqlite: typeof sqliteCore;
  step(type: StepType, run?: StepRun): void;
  perform(kind: string, run: StepRun): void;
  service(spec: ServiceSpec): void;
  product(spec: ProductSpec): void;
  command<I, O>(command: Command<I, O>): Command<I, O>;
  tool<I extends Record<string, unknown>, O>(tool: PluginTool<I, O>): void;
  taskField(spec: TaskFieldSpec): void;
  setTaskField(taskId: string, id: string, value: unknown): void;
  taskAction(spec: TaskActionSpec): void;
  taskBadge(spec: TaskBadgeSpec): void;
  documentParser(spec: DocumentParser): void;
  on(event: Observed, observer: (payload: Record<string, unknown>) => unknown): void;
  guard<K extends Guarded>(event: K, policy: GuardShapes[K]): void;
  settings(schema: z.ZodObject): void;
  setting(key: string): unknown;
  secret(): z.ZodString;
  store(spec: { migrations: { id: string; up: string[] | ((db: PluginDb) => void) }[] }): PluginDb;
  state(namespace?: string): PluginState;
}

export interface Plugin {
  id: string;
  name?: string;
  version?: string;
  register(api: PluginApi): void;
}

export const definePlugin = (plugin: Plugin): Plugin => plugin;
