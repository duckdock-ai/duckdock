import { READS_ITSELF, rulesChain } from './projectRules.js';
import { PLAN_TOOL } from '../plan.js';
import type { Effort } from '../../platform/effort.shared.js';
import { z } from 'zod';
import { readJson } from '../../platform/stored.js';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { codexTools, skillsText } from './codexTools.js';
import { agentEnv } from './hostEnv.js';
import { RESULT_OUTPUT_CHARS, RESULT_TEXT_CHARS, SUMMARY_CHARS, type AgentEvent, type AgentRuntime, type RunSpec } from './types.js';

const STDERR_TAIL_CHARS = 2000;
const CODEX_SHELL = 'Bash';

export const codexEnv = (passed: Record<string, string>, toolServers: Record<string, string>): Record<string, string> => agentEnv({ ...passed, ...toolServers });

const item = z.object({
  id: z.string().optional(), type: z.string().optional(), text: z.string().optional(), command: z.unknown().optional(), exit_code: z.number().nullable().optional(),
  aggregated_output: z.unknown().optional(), changes: z.array(z.object({ path: z.string() })).optional(),
  items: z.array(z.object({ text: z.string(), completed: z.boolean() })).optional(),
});
const event = z.object({ type: z.string(), thread_id: z.string().optional(), item: item.optional() });
const NO_ITEM: z.infer<typeof item> = {};

const CODEX_EFFORT: Record<Effort, string> = { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'xhigh' };
const effortArgs = (spec: RunSpec): string[] => (spec.effort ? ['-c', `model_reasoning_effort=${CODEX_EFFORT[spec.effort]}`] : []);

function argsFor(spec: RunSpec, toolArgs: string[]): string[] {
  const prompt = spec.sessionId ? spec.prompt : [spec.systemPrompt, rulesChain(spec.cwd, READS_ITSELF.agents), skillsText(spec.pluginParts?.skills ?? []), spec.prompt].filter(Boolean).join('\n\n');
  return spec.sessionId
    ? ['exec', 'resume', spec.sessionId, '--json', ...effortArgs(spec), ...toolArgs, prompt]
    : ['exec', '--json', '--sandbox', 'workspace-write', ...(spec.model ? ['--model', spec.model] : []), ...effortArgs(spec), ...toolArgs, prompt];
}

function completedEvents(it: z.infer<typeof item>, ms: number | undefined): AgentEvent[] {
  if (it.type === 'agent_message' && it.text) return [{ type: 'message', text: it.text }];
  if (it.type === 'command_execution') return [{ type: 'tool_result', ok: it.exit_code === 0, text: String(it.aggregated_output ?? '').slice(0, RESULT_TEXT_CHARS), output: String(it.aggregated_output ?? '').slice(0, RESULT_OUTPUT_CHARS), ...(ms === undefined ? {} : { ms }) }];
  if (it.type === 'file_change') return [{ type: 'tool_call', name: 'Edit', summary: (it.changes ?? []).map((c) => c.path).join(', ').slice(0, SUMMARY_CHARS) }];
  return [];
}

export function commandTimer(spec: Pick<RunSpec, 'after'>, now: () => number = Date.now) {
  const began = new Map<string, number>();
  let ended: string | null = null;
  return {
    ended: () => ended,
    take(ev: z.infer<typeof event>): number | undefined {
      const it = ev.item;
      if (it?.type !== 'command_execution' || !it.id) return undefined;
      if (ev.type === 'item.started') { began.set(it.id, now()); return undefined; }
      if (ev.type !== 'item.completed') return undefined;
      const ms = now() - (began.get(it.id) ?? now());
      began.delete(it.id);
      const after = spec.after?.({ tool: CODEX_SHELL, input: { command: String(it.command ?? '') }, ok: it.exit_code === 0, ms }) ?? {};
      ended ??= after.end ?? null;
      return ms;
    },
  };
}

const TODO_EVENTS = ['item.started', 'item.updated', 'item.completed'];
function todoEvents(ev: z.infer<typeof event>, seq: number): AgentEvent[] {
  const list = ev.item?.items ?? [];
  const now = list.findIndex((one) => !one.completed);
  const todos = list.map((one, at) => ({ content: one.text, status: one.completed ? 'completed' : at === now ? 'in_progress' : 'pending', activeForm: '' }));
  const id = `${ev.item?.id ?? PLAN_TOOL}:${seq}`;
  return [{ type: 'tool_call', name: PLAN_TOOL, summary: '', id, input: { todos } }, { type: 'tool_result', ok: true, text: '', id }];
}

function eventsOf(ev: z.infer<typeof event>, ms: number | undefined, seq: number): AgentEvent[] {
  if (ev.type === 'thread.started' && ev.thread_id) return [{ type: 'started', sessionId: ev.thread_id }];
  if (TODO_EVENTS.includes(ev.type) && ev.item?.type === 'todo_list') return todoEvents(ev, seq);
  if (ev.type === 'item.started' && ev.item?.type === 'command_execution') return [{ type: 'tool_call', name: CODEX_SHELL, summary: String(ev.item.command ?? '').slice(0, SUMMARY_CHARS), input: { command: String(ev.item.command ?? '') } }];
  if (ev.type === 'item.completed') return completedEvents(ev.item ?? NO_ITEM, ms);
  return [];
}

export const codex: AgentRuntime = {
  id: 'codex',
  label: 'Codex CLI',
  available: async () => Bun.which('codex') !== null,

  async *start(spec: RunSpec): AsyncGenerator<AgentEvent> {
    const tools = codexTools({ ...spec.tools, ...spec.pluginParts?.mcp });
    const child = spawn('codex', argsFor(spec, tools.args), { cwd: spec.cwd, stdio: ['ignore', 'pipe', 'pipe'], env: codexEnv(spec.env, tools.env) });
    spec.abort.signal.addEventListener('abort', () => child.kill('SIGTERM'));
    let stderr = '';
    child.stderr.on('data', (d) => (stderr = (stderr + d).slice(-STDERR_TAIL_CHARS)));
    const exit = new Promise<number | null>((res) => { child.on('close', res); child.on('error', () => res(1)); });

    let turns = 0;
    const timer = commandTimer(spec);
    let seq = 0;
    for await (const line of createInterface({ input: child.stdout })) {
      const ev = readJson(line, event);
      if (!ev) continue;
      if (ev.type === 'turn.completed') turns++;
      yield* eventsOf(ev, timer.take(ev), seq++);
      if (timer.ended()) child.kill('SIGTERM');
    }
    const code = await exit;
    yield { type: 'usage', turns };
    const ended = timer.ended();
    if (ended) { yield { type: 'finished', ok: false, error: ended }; return; }
    yield code === 0 ? { type: 'finished', ok: true } : { type: 'finished', ok: false, error: stderr.trim() || `codex exited with ${code}` };
  },
};
