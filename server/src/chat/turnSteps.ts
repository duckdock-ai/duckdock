import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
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
const HIDDEN_TOOLS = new Set(['ToolSearch', 'AskUserQuestion', ...PLAN_READS]);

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

type Content = Exclude<SDKUserMessage['message']['content'], string>;
const resultText = (content: Extract<Content[number], { type: 'tool_result' }>['content']): string => {
  if (content === undefined) return '';
  if (typeof content === 'string') return content;
  return content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
};

interface Open { line: number | null; name: string; input: unknown; started: number }
interface Block { type: string; id?: string; name?: string; input?: unknown }
export function turnSteps(projectId: string, conversationId: string, say: (role: 'tool', text: string) => { id: number }) {
  const open = new Map<string, Open>();
  const plan = planBoard(projectId, conversationId);
  return {
    started(block: Block): boolean {
      if (block.type !== 'tool_use' || !block.name || !block.id || HIDDEN_TOOLS.has(block.name)) return false;
      const name = block.name.replace(DUCKDOCK_TOOL, '');
      const planned = PLAN_CHANGES.includes(name);
      const line = planned ? null : say('tool', `${name} ${JSON.stringify(block.input).slice(0, TOOL_INPUT_CHARS)}`).id;
      open.set(block.id, { line, name, input: block.input, started: Date.now() });
      return !planned;
    },
    ended(msg: Pick<SDKUserMessage, 'message' | 'tool_use_result'>) {
      const { content } = msg.message;
      if (typeof content === 'string') return;
      for (const block of content) {
        const step = block.type === 'tool_result' ? open.get(block.tool_use_id) : undefined;
        if (block.type !== 'tool_result' || step === undefined) continue;
        open.delete(block.tool_use_id);
        const ok = block.is_error !== true;
        if (step.line === null) { if (ok) plan({ name: step.name, input: step.input, result: msg.tool_use_result }); continue; }
        const ms = Date.now() - step.started;
        const output = redacted(resultText(block.content));
        setChatOutcome(step.line, JSON.stringify({ ok, ms, output: output.slice(0, STEP_OUTPUT_CHARS), cut: Math.max(0, output.length - STEP_OUTPUT_CHARS) }));
        announce({ type: 'chat_step', project_id: projectId, line: step.line, ok, ms });
      }
    },
  };
}
