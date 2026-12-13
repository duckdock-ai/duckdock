import { freeSlug } from '../platform/slug.shared.js';
import { z } from 'zod';
import { listOf, readJson } from '../platform/stored.js';
import { m } from '../platform/i18n.js';
import type { Project, Task } from '../db.js';
import { pluginProperties } from './taskExtensions.js';
import { present } from '../platform/present.shared.js';

export type PropertyType = 'select' | 'text' | 'number' | 'date' | 'checkbox';
export interface PropertyOption { id: string; name: string; color: string; flow?: string }
export interface Property {
  id: string; name: string; type: PropertyType;
  options?: PropertyOption[];
  plugin?: string;
}
export type PropertyValue = string | number | boolean;
export type TaskProps = Record<string, PropertyValue>;

export const PRIORITY = 'priority';
export const TYPE = 'type';
export const BUG = 'bug';
export const SMALL = 'small';
export const RESEARCH = 'research';
const TYPES = ['select', 'text', 'number', 'date', 'checkbox'] as const satisfies PropertyType[];
const COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray'];
const MAX_PROPERTIES = 24;
const MAX_OPTIONS = 30;
const MAX_NAME_CHARS = 40;
const MAX_TEXT_CHARS = 500;
const PLUGIN_MARK = '.';

export const typeProperty = (): Property => ({
  id: TYPE, name: m().propType, type: 'select',
  options: [{ id: 'task', name: m().typeTask, color: 'gray' }, { id: BUG, name: m().typeBug, color: 'red' }, { id: SMALL, name: m().typeSmall, color: 'blue' }, { id: RESEARCH, name: m().typeResearch, color: 'purple' }],
});
export const withTypeFlows = (schema: Property[], flows: Record<string, string>): Property[] =>
  schema.map((p) => (p.id === TYPE ? { ...p, options: p.options?.map((o) => (flows[o.id] ? { ...o, flow: flows[o.id] } : o)) } : p));
export const flowOfType = (schema: Property[], props: TaskProps): string | undefined => schema.find((p) => p.id === TYPE)?.options?.find((o) => o.id === props[TYPE])?.flow;

export const defaultProperties = (): Property[] => [{
  id: PRIORITY, name: m().propPriority, type: 'select',
  options: [
    { id: 'urgent', name: m().priorityUrgent, color: 'red' },
    { id: 'high', name: m().priorityHigh, color: 'orange' },
    { id: 'medium', name: m().priorityMedium, color: 'yellow' },
    { id: 'low', name: m().priorityLow, color: 'gray' },
  ],
}, typeProperty()];

const slug = (name: string, taken: Set<string>) => {
  const id = freeSlug(name, taken, 'p');
  taken.add(id);
  return id;
};

const optionShape = z.object({ id: z.string().optional().catch(undefined), name: z.string().catch(''), color: z.string().optional().catch(undefined), flow: z.string().optional().catch(undefined) }).catch({ id: undefined, name: '', color: undefined, flow: undefined });
const propertyShape = z.object({ id: z.string().optional().catch(undefined), name: z.string(), type: z.enum(TYPES), options: z.array(optionShape).catch([]) });

export function parseProperties(raw: unknown): Property[] {
  const ids = new Set<string>();
  return readJson(raw, listOf(propertyShape, MAX_PROPERTIES), []).flatMap((p): Property[] => {
    const name = p.name.trim().slice(0, MAX_NAME_CHARS);
    if (!name || p.id?.includes(PLUGIN_MARK)) return [];
    const id = p.id && !ids.has(p.id) ? (ids.add(p.id), p.id) : slug(name, ids);
    if (p.type !== 'select') return [{ id, name, type: p.type }];
    const optionIds = new Set<string>();
    const options = p.options.slice(0, MAX_OPTIONS).flatMap((o, i): PropertyOption[] => {
      const optionName = o.name.trim().slice(0, MAX_NAME_CHARS);
      if (!optionName) return [];
      const optionId = o.id && !optionIds.has(o.id) ? (optionIds.add(o.id), o.id) : slug(optionName, optionIds);
      return [{ id: optionId, name: optionName, color: o.color && COLORS.includes(o.color) ? o.color : present(COLORS[i % COLORS.length], 'colour'), ...(o.flow ? { flow: o.flow } : {}) }];
    });
    return [{ id, name, type: p.type, options }];
  });
}

export function projectProperties(project: Pick<Project, 'properties'>): Property[] {
  return [...(project.properties ? parseProperties(project.properties) : defaultProperties()), ...pluginProperties()];
}

const propertyValue = z.union([z.string(), z.number(), z.boolean()]);
const propsShape = z.record(z.string(), z.unknown()).transform((all): TaskProps => {
  const kept: TaskProps = {};
  for (const [id, value] of Object.entries(all)) { const read = propertyValue.safeParse(value); if (read.success) kept[id] = read.data; }
  return kept;
});
export const taskProps = (task: Pick<Task, 'props'>): TaskProps => readJson(task.props, propsShape, {});

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export function valueFor(prop: Property, raw: unknown): PropertyValue | undefined {
  switch (prop.type) {
    case 'select': {
      const option = prop.options?.find((o) => o.id === raw) ?? prop.options?.find((o) => same(o.name, String(raw)));
      if (!option) throw new Error(`"${prop.name}" has no choice "${String(raw)}". Choices: ${prop.options?.map((o) => o.name).join(', ') || 'none'}.`);
      return option.id;
    }
    case 'number': {
      const n = Number(raw);
      if (!Number.isFinite(n)) throw new Error(`"${prop.name}" is a number.`);
      return n;
    }
    case 'checkbox': return raw === true || raw === 'true' ? true : undefined;
    case 'date':
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(raw))) throw new Error(`"${prop.name}" is a date written as YYYY-MM-DD.`);
      return String(raw);
    default: return String(raw).slice(0, MAX_TEXT_CHARS);
  }
}
export function changeProps(schema: Property[], current: TaskProps, changes: Record<string, unknown>): TaskProps {
  const next: TaskProps = { ...current };
  for (const [key, raw] of Object.entries(changes)) {
    const prop = schema.find((p) => p.id === key) ?? schema.find((p) => same(p.name, key));
    if (!prop) throw new Error(`No property "${key}". Properties: ${schema.map((p) => p.name).join(', ') || 'none'}.`);
    const value = raw === null || raw === undefined || raw === '' ? undefined : valueFor(prop, raw);
    if (value === undefined) delete next[prop.id]; else next[prop.id] = value;
  }
  return next;
}

export function readableProps(schema: Property[], props: TaskProps): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of schema) {
    const v = props[p.id];
    if (v === undefined) continue;
    out[p.name] = p.type === 'select' ? p.options?.find((o) => o.id === v)?.name ?? String(v) : String(v);
  }
  return out;
}

export function priorityRank(schema: Property[], props: TaskProps): number {
  const options = schema.find((p) => p.id === PRIORITY && p.type === 'select')?.options ?? [];
  const at = options.findIndex((o) => o.id === props[PRIORITY]);
  return at < 0 ? options.length : at;
}
