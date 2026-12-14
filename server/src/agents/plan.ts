import { z } from 'zod';
import { PLAN_STATES, type PlanItem } from './plan.shared.js';

export const PLAN_TOOL = 'TodoWrite';
export const PLAN_CHANGES = [PLAN_TOOL, 'TaskCreate', 'TaskUpdate'];
const PLAN_READS = ['TaskList', 'TaskGet'];
export const PLAN_TOOLS = [...PLAN_CHANGES, ...PLAN_READS];
export const isPlanRead = (name: string): boolean => PLAN_READS.includes(name);

const state = z.enum(PLAN_STATES);
export const todosInput = z.object({
  todos: z.array(z.object({
    content: z.string().min(1).describe('What the item is, in the imperative: "Run the tests"'),
    status: state.describe('pending, in_progress (at most one item at a time) or completed'),
    activeForm: z.string().default('').describe('The same item while it is being done: "Running the tests"'),
  })).describe('The whole plan, every item in order; it replaces the plan before'),
});
const created = z.object({ subject: z.string(), activeForm: z.string().default('') });
const createdResult = z.object({ task: z.object({ id: z.string(), subject: z.string() }) });
const updated = z.object({ taskId: z.string(), subject: z.string().optional(), activeForm: z.string().optional(), status: z.union([state, z.literal('deleted')]).optional() });

export interface PlanCall { name: string; input: unknown; result: unknown }

export const todosPlan = (todos: z.infer<typeof todosInput>['todos']): PlanItem[] => todos.map((todo, i) => ({ id: String(i + 1), text: todo.content, active: todo.activeForm, state: todo.status }));

export function plannedBy(items: PlanItem[], call: PlanCall): PlanItem[] {
  if (call.name === PLAN_TOOL) {
    const list = todosInput.safeParse(call.input);
    return list.success ? todosPlan(list.data.todos) : items;
  }
  if (call.name === 'TaskCreate') {
    const input = created.safeParse(call.input);
    const result = createdResult.safeParse(call.result);
    return input.success && result.success ? [...items, { id: result.data.task.id, text: result.data.task.subject, active: input.data.activeForm, state: 'pending' }] : items;
  }
  const change = updated.safeParse(call.input);
  if (call.name !== 'TaskUpdate' || !change.success) return items;
  const { taskId, subject, activeForm, status } = change.data;
  if (status === 'deleted') return items.filter((item) => item.id !== taskId);
  return items.map((item) => (item.id === taskId ? { ...item, text: subject ?? item.text, active: activeForm ?? item.active, state: status ?? item.state } : item));
}
