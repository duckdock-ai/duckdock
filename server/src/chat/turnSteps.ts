import { z } from 'zod';
import { addChat, lastChatOf, setChatOutcome, setChatText } from '../db.js';
import { announce } from '../platform/bus.js';
import { redacted } from '../platform/redact.js';
import { DUCKDOCK_TOOL } from '../platform/toolServer.js';
import { PLAN_STATES, planOf, planText, type PlanItem } from './plan.shared.js';

const TOOL_INPUT_CHARS = 300;
const STEP_OUTPUT_CHARS = 4000;
const PLAN_CHANGES = ['TodoWrite', 'TaskCreate', 'TaskUpdate'];
const PLAN_READS = ['TaskList', 'TaskGet'];
export const PLAN_TOOLS = [...PLAN_CHANGES, ...PLAN_READS];
export const ASK_TOOL = 'ask_person';
const HIDDEN_TOOLS = new Set(['ToolSearch', ASK_TOOL, ...PLAN_READS]);

const state = z.enum(PLAN_STATES);
const todos = z.object({ todos: z.array(z.object({ content: z.string(), status: state, activeForm: z.string().default('') })) });
const created = z.object({ subject: z.string(), activeForm: z.string().default('') });
const createdResult = z.object({ task: z.object({ id: z.string(), subject: z.string() }) });
const updated = z.object({ taskId: z.string(), subject: z.string().optional(), activeForm: z.string().optional(), status: z.union([state, z.literal('deleted')]).optional() });

function plannedBy(items: PlanItem[], call: { name: string; input: unknown; result: unknown }): PlanItem[] {
  if (call.name === 'TodoWrite') {
    const list = todos.safeParse(call.input);
    return list.success ? list.data.todos.map((todo, i) => ({ id: String(i + 1), text: todo.content, active: todo.activeForm, state: todo.status })) : items;
  }
  if (call.name === 'TaskCreate') {
    const input = created.safeParse(call.input);
    const result = createdResult.safeParse(call.result);
    return input.success && result.success ? [...items, { id: result.data.task.id, text: result.data.task.subject, active: input.data.activeForm, state: 'pending' }] : items;
  }
  const change = updated.safeParse(call.input);
  if (!change.success) return items;
  const { taskId, subject, activeForm, status } = change.data;
  if (status === 'deleted') return items.filter((item) => item.id !== taskId);
  return items.map((item) => (item.id === taskId ? { ...item, text: subject ?? item.text, active: activeForm ?? item.active, state: status ?? item.state } : item));
}

function planBoard(projectId: string, conversationId: string) {
  let items = planOf(lastChatOf(conversationId, 'plan')?.text ?? '');
  let line: number | null = null;
  return (call: { name: string; input: unknown; result: unknown }) => {
    const next = plannedBy(items, call);
    if (planText(next) === planText(items) && (line !== null || !next.length)) return;
    items = next;
    if (line === null) line = addChat(projectId, 'plan', planText(items), { conversationId }).id;
    else setChatText(line, planText(items));
  };
}

interface Open { line: number | null; name: string; input: unknown; started: number }
interface Call { id: string; name: string; input: unknown }
interface Result { id: string; ok: boolean; output: string; data: unknown }
export function turnSteps(projectId: string, conversationId: string, say: (role: 'tool', text: string) => { id: number }) {
  const open = new Map<string, Open>();
  const plan = planBoard(projectId, conversationId);
  return {
    started(block: Call): boolean {
      const name = block.name.replace(DUCKDOCK_TOOL, '');
      if (HIDDEN_TOOLS.has(name)) return false;
      const planned = PLAN_CHANGES.includes(name);
      const line = planned ? null : say('tool', `${name} ${JSON.stringify(block.input).slice(0, TOOL_INPUT_CHARS)}`).id;
      open.set(block.id, { line, name, input: block.input, started: Date.now() });
      return !planned;
    },
    ended({ id, ok, output: said, data }: Result) {
      const step = open.get(id);
      if (step === undefined) return;
      open.delete(id);
      if (step.line === null) { if (ok) plan({ name: step.name, input: step.input, result: data }); return; }
      const ms = Date.now() - step.started;
      const output = redacted(said);
      setChatOutcome(step.line, JSON.stringify({ ok, ms, output: output.slice(0, STEP_OUTPUT_CHARS), cut: Math.max(0, output.length - STEP_OUTPUT_CHARS) }));
      announce({ type: 'chat_step', project_id: projectId, line: step.line, ok, ms });
    },
  };
}
