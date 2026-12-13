import { factsOf, FIELD, BUILT_IN_KIND, KIND_OF_PROPERTY, OPPOSITE, NEGATIVE, passes, RELATIVE_DAYS, TRUE, FALSE, type BuiltInField, type Condition, type FieldKind, type Filter, type FilterOp, type Facts } from '../../../server/src/shapes/viewFilter.shared';
import { isStory, needsOf, projectFlow, statusesOf, taskRoute, type Project, type State, type Task } from '../platform/api';
import { schemaOf, valuesOf } from '../platform/props';
import type { Dict } from '../platform/i18n';

export interface FilterChoice { id: string; name: string; color?: string | undefined }
export interface FilterField { id: string; name: string; kind: FieldKind; options: FilterChoice[] }

const FIRST: BuiltInField[] = [FIELD.status, FIELD.step, FIELD.agent];
const LATER: BuiltInField[] = [FIELD.story, FIELD.pipeline, FIELD.author, FIELD.title, FIELD.created, FIELD.updated, FIELD.done, FIELD.tokens, FIELD.waits, FIELD.branch, FIELD.pull];
const SHOWN_VALUES = 2;

const unique = (list: FilterChoice[]): FilterChoice[] => [...new Map(list.filter((o) => o.id).map((o) => [o.id, o])).values()];

function builtInChoices(t: Dict, project: Project, state: State, tasks: Task[]): Record<BuiltInField, FilterChoice[]> {
  const flow = projectFlow(project, state);
  const routed = tasks.map((task) => taskRoute(task, state).stage?.name ?? '');
  const steps = unique([...(flow?.stages ?? []).map((s) => s.name), ...routed].map((name) => ({ id: name, name })));
  const yesNo = [{ id: TRUE, name: t.filters.yes }, { id: FALSE, name: t.filters.no }];
  const needed = new Set(tasks.flatMap((task) => needsOf(task)));
  return {
    $status: statusesOf(project).map((x) => ({ id: x.id, name: x.name, color: x.color })), $step: steps, $agent: state.agents.map((a) => ({ id: a.id, name: a.name })),
    $author: unique(tasks.map((task) => ({ id: task.author ?? '', name: task.author_name || (task.author ?? '') }))), $story: tasks.filter(isStory).map((s) => ({ id: s.id, name: s.title })),
    $pipeline: state.pipelines.map((p) => ({ id: p.id, name: p.name })), $title: [], $created: [], $updated: [], $done: [], $tokens: [],
    $waits: tasks.filter((task) => needed.has(task.id)).map((task) => ({ id: task.id, name: task.title })), $branch: yesNo, $pull: yesNo,
  };
}
export function filterFields(t: Dict, project: Project, state: State, tasks: Task[]): FilterField[] {
  const choices = builtInChoices(t, project, state, tasks);
  const builtIn = (id: BuiltInField): FilterField => ({ id, name: t.filters.fields[id], kind: BUILT_IN_KIND[id], options: choices[id] });
  const props = schemaOf(project).map((p): FilterField => ({ id: p.id, name: p.name, kind: KIND_OF_PROPERTY[p.type], options: p.type === 'checkbox' ? choices.$branch : p.options ?? [] }));
  return [...FIRST.map(builtIn), ...props, ...LATER.map(builtIn)];
}

export function filteredTasks(tasks: Task[], filter: Filter, project: Project, state: State, now: number): Task[] {
  const schema = schemaOf(project);
  const open = new Set(state.tasks.filter((x) => x.status !== 'done').map((x) => x.id));
  const factsFor = (task: Task): Facts => {
    const { pipeline, stage } = taskRoute(task, state);
    return factsOf(task, { values: valuesOf(task), step: stage?.name ?? '', agent: (pipeline ? stage?.agent_id : task.agent_id) ?? '', isOpen: (id) => open.has(id) }, schema);
  };
  return tasks.filter((task) => passes(filter, factsFor(task), now));
}

export const listOf = (c: Condition): string[] => (c.value === undefined ? [] : Array.isArray(c.value) ? c.value : [c.value]).filter((v) => v !== '');
export const isRelativeDay = (text: string): text is (typeof RELATIVE_DAYS)[number] => RELATIVE_DAYS.some((one) => one === text);

export function dayName(t: Dict, text: string): string {
  if (isRelativeDay(text)) return t.filters.days[text];
  const at = new Date(`${text}T00:00:00`);
  return Number.isNaN(at.getTime()) ? text : at.toLocaleDateString(t.time.locale, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function valueText(t: Dict, c: Condition, field: FilterField | undefined): string {
  const values = listOf(c);
  if (!values.length) return '';
  if (field?.kind === 'date') return values.map((v) => dayName(t, v)).join(' – ');
  if (field?.kind === 'number') return values.join(' – ');
  const names = values.map((v) => field?.options.find((o) => o.id === v)?.name ?? v);
  return names.length > SHOWN_VALUES ? `${names.slice(0, SHOWN_VALUES).join(', ')} +${names.length - SHOWN_VALUES}` : names.join(', ');
}

export function choiceOp(op: FilterOp, count: number): FilterOp {
  const negative = NEGATIVE.includes(op);
  if (count > 1) return negative ? 'none_of' : 'any_of';
  if (op === 'any_of' || op === 'none_of') return negative ? 'is_not' : 'is';
  return op;
}
export const flipped = (op: FilterOp): FilterOp | undefined => OPPOSITE[op];
