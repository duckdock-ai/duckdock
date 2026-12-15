import { z } from 'zod';
import { extOfField, extOfTask, rewriteField, writeExt, type ExtValue, type Task } from '../db.js';
import { getLanguage } from '../platform/i18n.js';
import { wordsIn, type Worded } from '../services/services.shared.js';
import { taskProps, valueFor, type Property, type PropertyValue, type TaskProps } from './properties.js';
import type { PropertyType } from './propertyTypes.shared.js';
import { parseJson } from '../platform/stored.js';

export const BADGE_TONES = ['gray', 'blue', 'green', 'yellow', 'red', 'purple'] as const;
export type BadgeTone = (typeof BADGE_TONES)[number];
export interface TaskFieldSpec {
  id: string;
  name: string | Worded<string>;
  type: PropertyType;
  options?: { id: string; name: string | Worded<string>; color?: string }[];
  schema?: z.ZodType<PropertyValue>;
  version?: number;
  migrate?: (value: unknown, from: number) => unknown;
}
export interface PluginFields { values: TaskProps; damaged: string[]; off: { key: string; value: string }[] }
export interface TaskActionSpec { id: string; label: string | Worded<string>; command: string; icon?: string }
export interface TaskBadgeSpec { id: string; compute: (task: Task) => { text: string; tone?: BadgeTone } | null }
export interface ShownBadge { plugin: string; id: string; text: string; tone: BadgeTone }
export interface ShownAction { plugin: string; id: string; label: string; command: string; icon: string }

const FIELD_COLOR = 'gray';
const fields = new Map<string, { plugin: string; spec: TaskFieldSpec }>();
const actions = new Map<string, { plugin: string; spec: TaskActionSpec }>();
const badges = new Map<string, { plugin: string; spec: TaskBadgeSpec }>();

const said = (text: string | Worded<string>): string => (typeof text === 'string' ? text : wordsIn(text, getLanguage()));
export const pluginFieldId = (plugin: string, id: string) => `${plugin}.${id}`;
const keyOf = (plugin: string, id: string) => pluginFieldId(plugin, id);

function added<T>(registry: Map<string, { plugin: string; spec: T }>, plugin: string, id: string, spec: T): () => void {
  const key = keyOf(plugin, id);
  if (registry.has(key)) throw new Error(`"${key}" is already registered`);
  registry.set(key, { plugin, spec });
  return () => { registry.delete(key); };
}

const FIRST_VERSION = 1;
const versionOf = (spec: TaskFieldSpec) => spec.version ?? FIRST_VERSION;
const propertyOf = (plugin: string, spec: TaskFieldSpec): Property => ({
  id: pluginFieldId(plugin, spec.id), name: said(spec.name), type: spec.type, plugin,
  ...(spec.type === 'select' ? { options: (spec.options ?? []).map((option) => ({ id: option.id, name: said(option.name), color: option.color ?? FIELD_COLOR })) } : {}),
});
function checked(plugin: string, spec: TaskFieldSpec, raw: unknown): PropertyValue | undefined {
  const value = valueFor(propertyOf(plugin, spec), raw);
  if (value === undefined || !spec.schema) return value;
  const parsed = spec.schema.safeParse(value);
  if (!parsed.success) throw new Error(`"${said(spec.name)}": ${parsed.error.issues.map((issue) => issue.message).join('; ')}`);
  return parsed.data;
}
function readValue(plugin: string, spec: TaskFieldSpec, stored: string): PropertyValue | undefined {
  try { return checked(plugin, spec, parseJson(stored, z.unknown())); } catch { return undefined; }
}
function upgradeField(plugin: string, spec: TaskFieldSpec) {
  const version = versionOf(spec);
  const old = extOfField(plugin, spec.id).filter((row) => row.v < version);
  if (!old.length) return;
  if (!spec.migrate) throw new Error(`the task field "${spec.id}" is at version ${version} and has values of an older version, but no migrate`);
  const migrate = spec.migrate;
  const rows = old.map((row) => ({ task_id: row.task_id, value: JSON.stringify(checked(plugin, spec, migrate(parseJson(row.value, z.unknown()), row.v)) ?? null) }));
  rewriteField(plugin, spec.id, rows, version);
}
export function addTaskField(plugin: string, spec: TaskFieldSpec) {
  upgradeField(plugin, spec);
  return added(fields, plugin, spec.id, spec);
}
export function splitProps(changes: Record<string, unknown>): { user: Record<string, unknown>; plugin: Record<string, unknown> } {
  const entries = Object.entries(changes);
  return { user: Object.fromEntries(entries.filter(([key]) => !fields.has(key))), plugin: Object.fromEntries(entries.filter(([key]) => fields.has(key))) };
}
export function setPluginFields(taskId: string, changes: Record<string, unknown>) {
  const written: ExtValue[] = [];
  const cleared: { plugin: string; key: string }[] = [];
  for (const [key, raw] of Object.entries(changes)) {
    const field = fields.get(key);
    if (!field) throw new Error(`No plugin field "${key}".`);
    const value = raw === null || raw === undefined || raw === '' ? undefined : checked(field.plugin, field.spec, raw);
    if (value === undefined) cleared.push({ plugin: field.plugin, key: field.spec.id });
    else written.push({ plugin: field.plugin, key: field.spec.id, value: JSON.stringify(value), v: versionOf(field.spec) });
  }
  writeExt(taskId, written, cleared);
}
export const taskValues = (task: Pick<Task, 'id' | 'props'>): TaskProps => ({ ...taskProps(task), ...pluginFieldsOf(task).values });
export function pluginFieldsOf(task: Pick<Task, 'id'>): PluginFields {
  const shown: PluginFields = { values: {}, damaged: [], off: [] };
  for (const row of extOfTask(task.id)) {
    const key = pluginFieldId(row.plugin_id, row.key);
    const field = fields.get(key);
    if (!field) { shown.off.push({ key, value: row.value }); continue; }
    const value = readValue(field.plugin, field.spec, row.value);
    if (value === undefined) shown.damaged.push(key); else shown.values[key] = value;
  }
  return shown;
}
export const addTaskAction = (plugin: string, spec: TaskActionSpec) => added(actions, plugin, spec.id, spec);
export const addTaskBadge = (plugin: string, spec: TaskBadgeSpec) => added(badges, plugin, spec.id, spec);

export const pluginProperties = (): Property[] => [...fields.values()].map(({ plugin, spec }) => propertyOf(plugin, spec));

export const taskActions = (): ShownAction[] => [...actions.values()].map(({ plugin, spec }) => ({ plugin, id: spec.id, label: said(spec.label), command: spec.command, icon: spec.icon ?? '' }));

export function taskBadges(task: Task): ShownBadge[] {
  return [...badges.values()].flatMap(({ plugin, spec }) => {
    try {
      const shown = spec.compute(Object.freeze({ ...task, props: JSON.stringify(taskValues(task)) }));
      return shown?.text ? [{ plugin, id: spec.id, text: shown.text, tone: shown.tone ?? 'gray' }] : [];
    } catch { return []; }
  });
}

export const taskFieldsBy = (): { plugin: string; id: string }[] => [...fields.values()].map(({ plugin, spec }) => ({ plugin, id: spec.id }));
export const taskBadgesBy = (): { plugin: string; id: string }[] => [...badges.values()].map(({ plugin, spec }) => ({ plugin, id: spec.id }));
