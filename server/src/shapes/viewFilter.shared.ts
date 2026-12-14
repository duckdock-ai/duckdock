import { taskNeeds } from './pipeline.shared.js';

export const FILTER_OPS = ['is', 'is_not', 'any_of', 'none_of', 'contains', 'not_contains', 'is_empty', 'is_not_empty', 'before', 'after', 'between', 'greater', 'less'] as const;
export type FilterOp = (typeof FILTER_OPS)[number];
export type FilterValue = string | string[];
export interface Condition { property: string; op: FilterOp; value?: FilterValue | undefined }
export type InnerGroup = { and: Condition[] } | { or: Condition[] };
export type FilterNode = Condition | InnerGroup;
export type Filter = { and: FilterNode[] } | { or: FilterNode[] };
export type Joint = 'and' | 'or';

export const FIELD_KINDS = ['choice', 'text', 'number', 'date', 'flag'] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];
export const OPS_OF: Record<FieldKind, readonly FilterOp[]> = {
  choice: ['is', 'is_not', 'any_of', 'none_of', 'is_empty', 'is_not_empty'],
  text: ['contains', 'not_contains', 'is', 'is_not', 'is_empty', 'is_not_empty'],
  number: ['greater', 'less', 'between', 'is', 'is_not', 'is_empty', 'is_not_empty'],
  date: ['is', 'is_not', 'before', 'after', 'between', 'is_empty', 'is_not_empty'],
  flag: ['is', 'is_not'],
};
export const UNARY: readonly FilterOp[] = ['is_empty', 'is_not_empty'];
export const OPPOSITE: Partial<Record<FilterOp, FilterOp>> = { is: 'is_not', is_not: 'is', any_of: 'none_of', none_of: 'any_of', contains: 'not_contains', not_contains: 'contains', is_empty: 'is_not_empty', is_not_empty: 'is_empty' };
export const NEGATIVE: readonly FilterOp[] = ['is_not', 'none_of', 'not_contains', 'is_empty'];

export const FIELD = {
  status: '$status', step: '$step', agent: '$agent', author: '$author', story: '$story', pipeline: '$pipeline', title: '$title',
  created: '$created', updated: '$updated', done: '$done', tokens: '$tokens', waits: '$waits', branch: '$branch', pull: '$pull',
} as const;
export type BuiltInField = (typeof FIELD)[keyof typeof FIELD];
export const BUILT_IN_KIND: Record<BuiltInField, FieldKind> = {
  $status: 'choice', $step: 'choice', $agent: 'choice', $author: 'choice', $story: 'choice', $pipeline: 'choice', $title: 'text',
  $created: 'date', $updated: 'date', $done: 'date', $tokens: 'number', $waits: 'choice', $branch: 'flag', $pull: 'flag',
};
export const BUILT_IN_FIELDS = Object.values(FIELD);
export const isBuiltIn = (id: string): id is BuiltInField => BUILT_IN_FIELDS.some((one) => one === id);

export const RELATIVE_DAYS = ['today', 'yesterday', 'tomorrow', 'past_week', 'past_month', 'this_week', 'last_week', 'next_week', 'this_month', 'last_month', 'next_month'] as const;
export type RelativeDay = (typeof RELATIVE_DAYS)[number];
export const TRUE = 'true';
export const FALSE = 'false';
export const EMPTY_FILTER: Filter = { and: [] };

export type Fact =
  | { kind: 'choice'; values: string[] }
  | { kind: 'text'; value: string }
  | { kind: 'number'; value: number | null }
  | { kind: 'date'; value: number | null }
  | { kind: 'flag'; value: boolean };
export type Facts = Record<string, Fact>;

export type PropertyKind = 'select' | 'text' | 'number' | 'date' | 'checkbox';
export interface FieldSchema { id: string; type: PropertyKind }
export const KIND_OF_PROPERTY: Record<PropertyKind, FieldKind> = { select: 'choice', text: 'text', number: 'number', date: 'date', checkbox: 'flag' };
export const kindOf = (id: string, schema: readonly FieldSchema[]): FieldKind | undefined => {
  if (isBuiltIn(id)) return BUILT_IN_KIND[id];
  const prop = schema.find((p) => p.id === id);
  return prop ? KIND_OF_PROPERTY[prop.type] : undefined;
};

export interface FilterTask {
  id: string; title: string; status: string; status_id?: string | undefined; agent_id: string | null; pipeline_id: string | null; stage_id: string | null;
  parent_id?: string | null | undefined; author?: string | undefined; branch: string | null; created?: number | undefined; updated: number;
  tokens_in: number; tokens_out: number; needs?: string | undefined; pulls?: readonly unknown[] | undefined;
}
export interface FactSource {
  values: Record<string, string | number | boolean>;
  step: string; agent: string;
  isOpen: (taskId: string) => boolean;
}
const FINISHED = 'done';
const DAY_MS = 86_400_000;
const WEEK_DAYS = 7;
const MONTH_DAYS = 30;
const MONDAY_SHIFT = 6;
const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

const choice = (...values: (string | null | undefined)[]): Fact => ({ kind: 'choice', values: values.filter((v): v is string => !!v) });
const dayOfText = (text: string): number | null => (DATE_SHAPE.test(text) ? new Date(`${text}T00:00:00`).getTime() : null);

function propertyFact(type: PropertyKind, value: string | number | boolean | undefined): Fact {
  switch (type) {
    case 'select': return choice(value === undefined ? '' : String(value));
    case 'text': return { kind: 'text', value: value === undefined ? '' : String(value) };
    case 'number': return { kind: 'number', value: typeof value === 'number' ? value : value === undefined || value === '' ? null : Number(value) };
    case 'date': return { kind: 'date', value: value === undefined ? null : dayOfText(String(value)) };
    case 'checkbox': return { kind: 'flag', value: value === true || value === TRUE };
    default: { const never: never = type; return never; }
  }
}

export function factsOf(task: FilterTask, source: FactSource, schema: readonly FieldSchema[]): Facts {
  const facts: Facts = {
    [FIELD.status]: choice(task.status_id ?? task.status), [FIELD.step]: choice(task.stage_id ? source.step : ''), [FIELD.agent]: choice(source.agent),
    [FIELD.author]: choice(task.author), [FIELD.story]: choice(task.parent_id), [FIELD.pipeline]: choice(task.pipeline_id),
    [FIELD.title]: { kind: 'text', value: task.title }, [FIELD.created]: { kind: 'date', value: task.created ?? null }, [FIELD.updated]: { kind: 'date', value: task.updated },
    [FIELD.done]: { kind: 'date', value: task.status === FINISHED ? task.updated : null }, [FIELD.tokens]: { kind: 'number', value: task.tokens_in + task.tokens_out },
    [FIELD.waits]: choice(...taskNeeds(task).filter(source.isOpen)), [FIELD.branch]: { kind: 'flag', value: !!task.branch }, [FIELD.pull]: { kind: 'flag', value: !!task.pulls?.length },
  };
  for (const prop of schema) facts[prop.id] = propertyFact(prop.type, source.values[prop.id]);
  return facts;
}

const startOfDay = (at: number) => { const d = new Date(at); d.setHours(0, 0, 0, 0); return d.getTime(); };
const shiftDays = (at: number, days: number) => { const d = new Date(at); d.setDate(d.getDate() + days); return d.getTime(); };
const days = (from: number, count: number): [number, number] => [from, shiftDays(from, count)];
function monthOf(now: number, shift: number): [number, number] {
  const d = new Date(now);
  return [new Date(d.getFullYear(), d.getMonth() + shift, 1).getTime(), new Date(d.getFullYear(), d.getMonth() + shift + 1, 1).getTime()];
}
function relativeRange(word: RelativeDay, now: number): [number, number] {
  const today = startOfDay(now);
  const monday = shiftDays(today, -((new Date(today).getDay() + MONDAY_SHIFT) % WEEK_DAYS));
  const ranges: Record<RelativeDay, () => [number, number]> = {
    today: () => days(today, 1), yesterday: () => days(shiftDays(today, -1), 1), tomorrow: () => days(shiftDays(today, 1), 1),
    past_week: () => [shiftDays(today, 1 - WEEK_DAYS), shiftDays(today, 1)], past_month: () => [shiftDays(today, 1 - MONTH_DAYS), shiftDays(today, 1)],
    this_week: () => days(monday, WEEK_DAYS), last_week: () => days(shiftDays(monday, -WEEK_DAYS), WEEK_DAYS), next_week: () => days(shiftDays(monday, WEEK_DAYS), WEEK_DAYS),
    this_month: () => monthOf(now, 0), last_month: () => monthOf(now, -1), next_month: () => monthOf(now, 1),
  };
  return ranges[word]();
}
const isRelative = (text: string): text is RelativeDay => RELATIVE_DAYS.some((one) => one === text);
export function dateRange(text: string, now: number): [number, number] | null {
  if (isRelative(text)) return relativeRange(text, now);
  const day = dayOfText(text);
  return day === null ? null : [day, day + DAY_MS];
}

const listOf = (value: FilterValue | undefined): string[] => (value === undefined ? [] : Array.isArray(value) ? value : [value]).filter((v) => v !== '');
const firstOf = (value: FilterValue | undefined): string => listOf(value)[0] ?? '';
const numberOf = (text: string): number | null => (text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : null);
const isEmpty = (fact: Fact): boolean => {
  switch (fact.kind) {
    case 'choice': return fact.values.length === 0;
    case 'text': return fact.value.trim() === '';
    case 'flag': return !fact.value;
    default: return fact.value === null;
  }
};

function choiceHolds(op: FilterOp, have: string[], want: string[]): boolean {
  if (!want.length) return true;
  const meets = have.some((v) => want.includes(v));
  return NEGATIVE.includes(op) ? !meets : meets;
}
function textHolds(op: FilterOp, have: string, wanted: string): boolean {
  const a = have.trim().toLowerCase();
  const b = wanted.trim().toLowerCase();
  if (!b) return true;
  if (op === 'contains') return a.includes(b);
  if (op === 'not_contains') return !a.includes(b);
  return (a === b) === (op === 'is');
}
function numberHolds(op: FilterOp, have: number | null, value: FilterValue | undefined): boolean {
  const [low, high] = listOf(value).map(numberOf);
  if (low === undefined || low === null) return true;
  if (have === null) return op === 'is_not';
  if (op === 'greater') return have > low;
  if (op === 'less') return have < low;
  if (op === 'between') return have >= low && (high === undefined || high === null || have <= high);
  return (have === low) === (op === 'is');
}
function dateHolds(op: FilterOp, have: number | null, value: FilterValue | undefined, now: number): boolean {
  const [from, to] = listOf(value).map((text) => dateRange(text, now));
  if (!from) return true;
  if (have === null) return op === 'is_not';
  if (op === 'before') return have < from[0];
  if (op === 'after') return have >= from[1];
  if (op === 'between') return have >= from[0] && have < (to ?? from)[1];
  return (have >= from[0] && have < from[1]) === (op === 'is');
}

export function holds(condition: Condition, fact: Fact | undefined, now: number): boolean {
  const have: Fact = fact ?? { kind: 'choice', values: [] };
  if (condition.op === 'is_empty') return isEmpty(have);
  if (condition.op === 'is_not_empty') return !isEmpty(have);
  switch (have.kind) {
    case 'choice': return choiceHolds(condition.op, have.values, listOf(condition.value));
    case 'text': return textHolds(condition.op, have.value, firstOf(condition.value));
    case 'number': return numberHolds(condition.op, have.value, condition.value);
    case 'date': return dateHolds(condition.op, have.value, condition.value, now);
    case 'flag': return (have.value === (firstOf(condition.value) !== FALSE)) === (condition.op === 'is');
    default: { const never: never = have; return never; }
  }
}

export const isGroup = (node: FilterNode): node is InnerGroup => 'and' in node || 'or' in node;
export const jointOf = (group: Filter | InnerGroup): Joint => ('or' in group ? 'or' : 'and');
export const nodesOf = (filter: Filter): FilterNode[] => ('or' in filter ? filter.or : filter.and);
export const conditionsIn = (group: InnerGroup): Condition[] => ('or' in group ? group.or : group.and);
export const filterOf = (joint: Joint, nodes: FilterNode[]): Filter => (joint === 'or' ? { or: nodes } : { and: nodes });
export const groupOf = (joint: Joint, conditions: Condition[]): InnerGroup => (joint === 'or' ? { or: conditions } : { and: conditions });
export const conditionsOf = (filter: Filter): Condition[] => nodesOf(filter).flatMap((node) => (isGroup(node) ? conditionsIn(node) : [node]));

function nodePasses(node: FilterNode, facts: Facts, now: number): boolean {
  if (!isGroup(node)) return holds(node, facts[node.property], now);
  const list = conditionsIn(node);
  if (!list.length) return true;
  return jointOf(node) === 'or' ? list.some((c) => holds(c, facts[c.property], now)) : list.every((c) => holds(c, facts[c.property], now));
}
export function passes(filter: Filter, facts: Facts, now: number): boolean {
  const list = nodesOf(filter);
  if (!list.length) return true;
  return jointOf(filter) === 'or' ? list.some((n) => nodePasses(n, facts, now)) : list.every((n) => nodePasses(n, facts, now));
}

const isRecord = (raw: unknown): raw is Record<string, unknown> => typeof raw === 'object' && raw !== null && !Array.isArray(raw);
const isOp = (raw: unknown): raw is FilterOp => FILTER_OPS.some((one) => one === raw);
const valueOf = (raw: unknown): FilterValue | undefined => (typeof raw === 'string' ? raw : Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : undefined);
function conditionOf(raw: unknown): Condition | null {
  if (!isRecord(raw) || typeof raw.property !== 'string' || !isOp(raw.op)) return null;
  const value = valueOf(raw.value);
  return { property: raw.property, op: raw.op, ...(value === undefined ? {} : { value }) };
}
function readGroup(raw: Record<string, unknown>): { joint: Joint; items: unknown[] } | null {
  const items = Array.isArray(raw.or) ? raw.or : Array.isArray(raw.and) ? raw.and : null;
  return items ? { joint: Array.isArray(raw.or) ? 'or' : 'and', items } : null;
}
export function readFilter(raw: unknown): Filter {
  const top = isRecord(raw) ? readGroup(raw) : null;
  if (!top) return EMPTY_FILTER;
  const nodes = top.items.flatMap((item): FilterNode[] => {
    const inner = isRecord(item) ? readGroup(item) : null;
    if (!inner) { const one = conditionOf(item); return one ? [one] : []; }
    return [groupOf(inner.joint, inner.items.flatMap((c) => { const one = conditionOf(c); return one ? [one] : []; }))];
  });
  return filterOf(top.joint, nodes);
}
