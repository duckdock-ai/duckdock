import { z } from 'zod';
import { CommandError, define } from '../platform/command.js';
import { deleteView, getProject, getView, listAgents, listPipelines, listTasks, listViews, putView, type Project, type Task, type ViewRow } from '../db.js';
import { m } from '../platform/i18n.js';
import { projectProperties, type Property } from '../fields/properties.js';
import { taskValues } from '../fields/taskExtensions.js';
import { projectStatuses } from '../fields/statuses.js';
import { flowOf } from '../flows/flow.js';
import { members } from '../people/people.ee.js';
import { START } from '../shapes/pipeline.shared.js';
import { shown } from './taskView.js';
import { readJson } from '../platform/stored.js';
import {
  conditionsIn, factsOf, filterOf, FIELD, FILTER_OPS, groupOf, isGroup, jointOf, kindOf, nodesOf, OPS_OF, passes, UNARY,
  type Condition, type FactSource, type Filter, type FilterNode,
} from '../shapes/viewFilter.shared.js';

export const TASKS = 'tasks';
const LAYOUTS = ['board', 'table'] as const;
const OPENS = ['side', 'full'] as const;
const MAX_RULES = 12;
const MAX_VALUES = 30;
const MAX_VIEWS = 24;
const MAX_PROPERTY_ID_CHARS = 64;
const MAX_RULE_VALUE_CHARS = 200;
const MAX_VIEW_NAME_CHARS = 60;

const ruleValue = z.union([z.string().max(MAX_RULE_VALUE_CHARS), z.array(z.string().max(MAX_RULE_VALUE_CHARS)).max(MAX_VALUES)]);
const condition = z.object({ property: z.string().max(MAX_PROPERTY_ID_CHARS), op: z.enum(FILTER_OPS), value: ruleValue.optional() });
const innerGroup = z.union([z.object({ and: z.array(condition).max(MAX_RULES) }), z.object({ or: z.array(condition).max(MAX_RULES) })]);
const filterNode = z.union([condition, innerGroup]);
const filter = z.union([z.object({ and: z.array(filterNode).max(MAX_RULES) }), z.object({ or: z.array(filterNode).max(MAX_RULES) })]);
export const viewSettings = z.object({
  layout: z.enum(LAYOUTS).default('board'),
  group: z.string().max(MAX_PROPERTY_ID_CHARS).default(''),
  filter: filter.default({ and: [] }),
  sort: z.object({ property: z.string().max(MAX_PROPERTY_ID_CHARS), desc: z.boolean().default(false) }).nullable().default(null),
  lanes: z.boolean().default(false),
  open: z.enum(OPENS).default('side'),
});
export type ViewSettings = z.infer<typeof viewSettings>;

export const shownView = (v: ViewRow) => ({ id: v.id, project_id: v.project_id, collection: v.collection, name: v.name, position: v.position, settings: readJson(v.settings, viewSettings, viewSettings.parse({})) });

function sourceOf(task: Task, isOpen: (id: string) => boolean): FactSource {
  const flow = task.pipeline_id ? flowOf(task) : undefined;
  const startId = flow?.edges.find((e) => e.from === START)?.to;
  const stage = flow?.stages.find((s) => s.id === task.stage_id) ?? flow?.stages.find((s) => s.id === startId);
  return { values: taskValues(task), step: stage?.name ?? '', agent: (flow ? stage?.agent_id : task.agent_id) ?? '', isOpen };
}
export function tasksOfView(view: ViewRow): Task[] {
  const project = getProject(view.project_id);
  const { filter: kept } = shownView(view).settings;
  const all = listTasks();
  const open = new Set(all.filter((t) => t.status !== 'done').map((t) => t.id));
  const schema = project ? projectProperties(project) : [];
  const now = Date.now();
  return all.filter((t) => t.project_id === view.project_id && !t.archived && passes(kept, factsOf(shown(t), sourceOf(t, (id) => open.has(id)), schema), now));
}

interface Choice { id: string; name: string }
interface Field { id: string; name: string; words: string[]; options: Choice[] | null }
const FIELD_WORDS: Record<string, string[]> = {
  [FIELD.status]: ['status', 'state'], [FIELD.step]: ['step', 'stage'], [FIELD.agent]: ['agent', 'assignee'], [FIELD.author]: ['author', 'created by'],
  [FIELD.story]: ['story', 'parent'], [FIELD.pipeline]: ['pipeline', 'flow'], [FIELD.title]: ['title', 'name'], [FIELD.created]: ['created'],
  [FIELD.updated]: ['updated', 'changed'], [FIELD.done]: ['done', 'completed', 'finished'], [FIELD.tokens]: ['tokens', 'spent'],
  [FIELD.waits]: ['waits for', 'waits_for', 'blocked by'], [FIELD.branch]: ['branch', 'has branch'], [FIELD.pull]: ['pull request', 'pr', 'has pr'],
};
function fieldsOf(project: Project, schema: Property[]): Field[] {
  const tasks = listTasks().filter((t) => t.project_id === project.id);
  const steps = [...new Set(listPipelines().flatMap((p) => flowOf({ pipeline_id: p.id, run_id: null })?.stages.map((s) => s.name) ?? []))].map((name) => ({ id: name, name }));
  const options: Record<string, Choice[] | null> = {
    [FIELD.status]: projectStatuses(project), [FIELD.step]: steps, [FIELD.agent]: listAgents(), [FIELD.author]: members(),
    [FIELD.story]: tasks.filter((t) => t.kind === 'story').map((t) => ({ id: t.id, name: t.title })), [FIELD.pipeline]: listPipelines(),
    [FIELD.waits]: tasks.map((t) => ({ id: t.id, name: t.title })),
  };
  const builtIn = Object.entries(FIELD_WORDS).map(([id, words]) => ({ id, name: words[0] ?? id, words, options: options[id] ?? null }));
  return [...builtIn, ...schema.map((p) => ({ id: p.id, name: p.name, words: [p.name], options: p.type === 'select' ? p.options ?? [] : null }))];
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const valueIn = (options: Choice[], value: string) => options.find((o) => o.id === value || same(o.name, value))?.id ?? value;
function resolveCondition(c: Condition, fields: Field[], schema: Property[]): Condition {
  const field = fields.find((f) => f.id === c.property) ?? fields.find((f) => f.words.some((w) => same(w, c.property)));
  if (!field) throw new CommandError('invalid', m().viewNoProperty(c.property, fields.map((f) => f.name).join(', ')));
  const ops = OPS_OF[kindOf(field.id, schema) ?? 'text'];
  if (!ops.includes(c.op)) throw new CommandError('invalid', m().viewBadOp(field.name, c.op, ops.join(', ')));
  if (UNARY.includes(c.op)) return { property: field.id, op: c.op };
  const { options } = field;
  const value = options && c.value !== undefined ? (Array.isArray(c.value) ? c.value.map((v) => valueIn(options, v)) : valueIn(options, c.value)) : c.value;
  return { property: field.id, op: c.op, ...(value === undefined ? {} : { value }) };
}
function resolveFilter(projectId: string, given: Filter): Filter {
  const project = getProject(projectId);
  if (!project) return given;
  const schema = projectProperties(project);
  const fields = fieldsOf(project, schema);
  const resolve = (c: Condition) => resolveCondition(c, fields, schema);
  return filterOf(jointOf(given), nodesOf(given).map((node): FilterNode => (isGroup(node) ? groupOf(jointOf(node), conditionsIn(node).map(resolve)) : resolve(node))));
}

function describeFilter(given: Filter, fields: Field[]): string {
  const word = (c: Condition) => {
    const field = fields.find((f) => f.id === c.property);
    const values = c.value === undefined ? [] : Array.isArray(c.value) ? c.value : [c.value];
    const named = values.map((v) => field?.options?.find((o) => o.id === v)?.name ?? v);
    return [field?.name ?? c.property, c.op, named.join(', ')].filter(Boolean).join(' ');
  };
  const joined = (parts: string[], joint: string) => parts.join(` ${joint.toUpperCase()} `);
  const parts = nodesOf(given).map((node) => (isGroup(node) ? `(${joined(conditionsIn(node).map(word), jointOf(node))})` : word(node)));
  return joined(parts, jointOf(given)) || 'none';
}
export function describeView(view: ViewRow) {
  const project = getProject(view.project_id);
  const { layout, filter: kept, sort } = shownView(view).settings;
  const schema = project ? projectProperties(project) : [];
  const fields = project ? fieldsOf(project, schema) : [];
  return { id: view.id, name: view.name, layout, filter: describeFilter(kept, fields), sort: sort ? `${schema.find((p) => p.id === sort.property)?.name ?? sort.property}${sort.desc ? ' desc' : ''}` : undefined, tasks: tasksOfView(view).length };
}

export const viewSave = define({
  name: 'view.save',
  effect: 'write',
  description: 'Create a saved view of the project tasks, or change one by id: its name, layout (board or table), filter, sort. '
    + 'A filter is {"and":[…]} or {"or":[…]}; an item is a condition {property, op, value} or one nested group {"and":[conditions]} / {"or":[conditions]}. '
    + 'property is a task property name, or one of: status, step, agent, author, story, pipeline, title, created, changed, done, tokens, waits for, branch, pr. '
    + 'op by kind: choices (status, step, agent, author, story, pipeline, waits for, select properties) is, is_not, any_of, none_of, is_empty, is_not_empty; '
    + 'text (title, text properties) contains, not_contains, is, is_not, is_empty, is_not_empty; numbers (tokens) greater, less, between, is, is_not, is_empty, is_not_empty; '
    + 'dates (created, changed, done, date properties) is, is_not, before, after, between, is_empty, is_not_empty; yes/no (branch, pr, checkboxes) is, is_not with "true" or "false". '
    + 'value is a name or id, a list of them for any_of / none_of, two values for between; a date is YYYY-MM-DD or today, yesterday, tomorrow, past_week, past_month, this_week, last_week, next_week, this_month, last_month, next_month.',
  input: z.object({ id: z.string().optional(), project_id: z.string(), name: z.string().trim().min(1).max(MAX_VIEW_NAME_CHARS), settings: viewSettings }),
  run: ({ id, project_id, name, settings }) => {
    if (!getProject(project_id)) throw new CommandError('not_found', m().projectMissing);
    const existing = id ? getView(id) : undefined;
    if (id && (!existing || existing.project_id !== project_id)) throw new CommandError('not_found', m().viewMissing);
    if (!existing && listViews().filter((v) => v.project_id === project_id).length >= MAX_VIEWS) throw new CommandError('invalid', m().viewsFull(MAX_VIEWS));
    return shownView(putView({ ...(existing ? { id: existing.id } : {}), project_id, collection: TASKS, name, settings: JSON.stringify({ ...settings, filter: resolveFilter(project_id, settings.filter) }) }));
  },
});

export const viewRemove = define({
  name: 'view.remove',
  effect: 'write',
  description: 'Delete a saved view. The tasks it showed are not touched.',
  input: z.object({ id: z.string() }),
  run: ({ id }) => {
    if (!getView(id)) throw new CommandError('not_found', m().viewMissing);
    deleteView(id);
    return { ok: true };
  },
});
