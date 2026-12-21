import { Database } from 'bun:sqlite';
import { join } from 'node:path';
import { z } from 'zod';
import { addSpend, zeroSpend, type Spend } from './record.js';
import type { ToolCall } from './lib/grade.js';

const MS_PER_S = 1000;
const ROUTE_EVENT = /chosen by/;
const RETURNING = ['changes', 'conflict', 'fail', 'failed'];
const REVIEWING = ['review', 'group'];

const runRow = z.object({ id: z.string(), task_id: z.string(), agent_name: z.string(), runtime: z.string(), kind: z.string(), status: z.string(), started: z.number(), ended: z.number().nullable(), tokens_in: z.number(), tokens_out: z.number(), cache_read: z.number(), cache_write: z.number(), cache_write_hour: z.number(), weighted: z.number() });
const taskRow = z.object({ id: z.string(), title: z.string(), status: z.string(), pipeline_id: z.string().nullable(), turns: z.number(), branch: z.string().nullable(), worktree: z.string().nullable(), report: z.string(), delivered: z.string(), kind: z.string().default('task'), needs: z.string().default('[]') });
export const eventRow = z.object({ task_id: z.string(), run_id: z.string().nullable(), ts: z.number(), kind: z.string(), actor: z.string(), text: z.string(), detail: z.string() });
const stepRow = z.object({ task_id: z.string().nullable(), seq: z.number(), name: z.string(), kind: z.string(), status: z.string(), outcome: z.string().nullable(), output: z.string(), started: z.number(), ended: z.number().nullable() });
export const chatRow = z.object({ id: z.number(), role: z.string(), text: z.string(), ts: z.number() });
const pipelineRow = z.object({ id: z.string(), name: z.string() });
const toolDetail = z.object({ tool: z.string() });
const contextRow = z.object({ kind: z.string(), agent_name: z.string(), started: z.number(), context: z.string() });
const skillChangeRow = z.object({ skill: z.string(), op: z.string(), actor: z.string(), why: z.string(), after: z.string(), file: z.string() });
const measuredPart = z.object({ name: z.string(), tokens: z.number(), loaded: z.boolean().optional() });
const measured = z.object({ total: z.number(), parts: z.array(measuredPart.extend({ kind: z.string().optional() })), systemTools: z.array(measuredPart), mcpTools: z.array(measuredPart) });
const BUILTIN_PART = 'System tools';
const LESSONS_SAVED = /^Review of the work: (.+) went into the skills/;
const LESSONS_NOTHING = /^Review of the work: nothing to save/;

export type RunRow = z.infer<typeof runRow>;
export type TaskRow = z.infer<typeof taskRow>;
export type EventRow = z.infer<typeof eventRow>;
export type StepRow = z.infer<typeof stepRow>;
export type ChatRow = z.infer<typeof chatRow>;
export type ContextRow = z.infer<typeof contextRow>;
export type SkillChangeRow = z.infer<typeof skillChangeRow>;

export interface Snapshot { runs: RunRow[]; tasks: TaskRow[]; events: EventRow[]; steps: StepRow[]; chat: ChatRow[]; pipelines: { id: string; name: string }[]; contexts: ContextRow[]; skill_changes: SkillChangeRow[] }

export function snapshot(home: string, projectId: string): Snapshot {
  const db = new Database(join(home, 'duckdock.db'), { readonly: true });
  try {
    const all = <T>(shape: z.ZodType<T>, sql: string, ...params: string[]) => z.array(shape).parse(db.query(sql).all(...params));
    const tasks = all(taskRow, 'SELECT id, title, status, pipeline_id, turns, branch, worktree, report, delivered, kind, needs FROM tasks WHERE project_id = ? ORDER BY created', projectId);
    return {
      runs: all(runRow, 'SELECT id, task_id, agent_name, runtime, kind, status, started, ended, tokens_in, tokens_out, cache_read, cache_write, cache_write_hour, weighted FROM runs WHERE project_id = ? ORDER BY started', projectId),
      tasks,
      events: all(eventRow, 'SELECT e.task_id, e.run_id, e.ts, e.kind, e.actor, e.text, e.detail FROM events e JOIN tasks t ON t.id = e.task_id WHERE t.project_id = ? ORDER BY e.id', projectId),
      steps: all(stepRow, 'SELECT r.task_id, s.seq, s.name, s.kind, s.status, s.outcome, s.output, s.started, s.ended FROM flow_steps s JOIN flow_runs r ON r.id = s.run_id WHERE r.project_id = ? ORDER BY r.started, s.seq', projectId),
      chat: all(chatRow, 'SELECT id, role, text, ts FROM chat WHERE project_id = ? ORDER BY id', projectId),
      pipelines: all(pipelineRow, 'SELECT id, name FROM pipelines'),
      contexts: all(contextRow, "SELECT kind, agent_name, started, context FROM runs WHERE project_id = ? AND context != '' ORDER BY started", projectId),
      skill_changes: all(skillChangeRow, 'SELECT skill, op, actor, why, after, file FROM skill_changes WHERE project_id = ? ORDER BY id', projectId),
    };
  } finally { db.close(); }
}

export const runsOpen = (home: string, projectId: string) => snapshot(home, projectId).runs.some((run) => run.ended === null);

const spendOf = (run: RunRow): Spend => ({
  runs: 1,
  fresh_in: Math.max(0, run.tokens_in - run.cache_read - run.cache_write),
  cache_read: run.cache_read,
  cache_write: run.cache_write,
  cache_write_hour: run.cache_write_hour,
  weighted: run.weighted,
  out: run.tokens_out,
  run_s: run.ended ? (run.ended - run.started) / MS_PER_S : 0,
});

export function spendByKind(runs: RunRow[]) {
  const byKind: Record<string, Spend> = {};
  let total = zeroSpend();
  for (const run of runs) {
    const one = spendOf(run);
    byKind[run.kind] = addSpend(byKind[run.kind] ?? zeroSpend(), one);
    total = addSpend(total, one);
  }
  return { total, by_kind: byKind };
}

const count = (names: string[]) => names.reduce<Record<string, number>>((acc, name) => ({ ...acc, [name]: (acc[name] ?? 0) + 1 }), {});

function toolName(event: EventRow): string {
  try { return toolDetail.parse(JSON.parse(event.detail)).tool; } catch { return event.text.split(' ')[0] ?? 'unknown'; }
}

export const runtimeCounts = (runs: RunRow[]) => count(runs.map((run) => run.runtime));

export const toolCounts = (events: EventRow[]) => count(events.filter((e) => e.kind === 'tool').map(toolName));

const callDetail = z.object({ tool: z.string(), input: z.record(z.string(), z.unknown()).default({}) });
const parsedOr = (text: string): unknown => { try { return JSON.parse(text); } catch { return null; } };
const agentCall = (event: EventRow): ToolCall => { const read = callDetail.safeParse(parsedOr(event.detail)); return read.success ? { who: 'agent', tool: read.data.tool, input: read.data.input } : { who: 'agent', tool: toolName(event), input: {} }; };
const leadCall = (row: ChatRow): ToolCall => {
  const text = row.text.trim();
  const at = text.indexOf(' ');
  const tool = at < 0 ? text : text.slice(0, at);
  const input = z.record(z.string(), z.unknown()).safeParse(parsedOr(at < 0 ? '' : text.slice(at + 1)));
  return { who: 'lead', tool, input: input.success ? input.data : {} };
};
export const toolCalls = (snap: Pick<Snapshot, 'events' | 'chat'>): ToolCall[] => [...snap.events.filter((e) => e.kind === 'tool').map(agentCall), ...snap.chat.filter((c) => c.role === 'tool').map(leadCall)];

const proposalShape = z.object({ items: z.array(z.object({ command: z.string(), input: z.record(z.string(), z.unknown()).default({}) })) });
export const proposedCalls = (chat: ChatRow[]): { command: string; input: Record<string, unknown> }[] => chat.filter((c) => c.role === 'proposal').flatMap((c) => { const read = proposalShape.safeParse(parsedOr(c.text)); return read.success ? read.data.items.map(({ command, input }) => ({ command, input })) : []; });

export const leadToolCounts = (chat: ChatRow[]) => count(chat.filter((c) => c.role === 'tool').map((c) => c.text.trim().split(/[\s(:]/)[0] ?? 'unknown'));

export function routeOf(snap: Snapshot) {
  const first = snap.tasks[0];
  const pipeline = first?.pipeline_id ? snap.pipelines.find((p) => p.id === first.pipeline_id)?.name ?? first.pipeline_id : null;
  const event = snap.events.find((e) => e.task_id === first?.id && e.kind === 'system' && ROUTE_EVENT.test(e.text));
  return { pipeline, event: event?.text ?? null };
}

export function stepsOf(snap: Snapshot) {
  const steps = snap.steps.map((s) => ({ name: s.name, kind: s.kind, status: s.status, outcome: s.outcome, seconds: s.ended ? (s.ended - s.started) / MS_PER_S : 0 }));
  return {
    steps,
    verdicts: snap.steps.filter((s) => REVIEWING.includes(s.kind) && s.outcome).map((s) => `${s.name}: ${s.outcome ?? ''}`),
    returns: snap.steps.filter((s) => s.outcome && RETURNING.includes(s.outcome)).length,
  };
}

export function answerOf(snap: Snapshot, sentFrom: number): string {
  const said = snap.events.filter((e) => e.kind === 'agent').map((e) => e.text);
  const reports = snap.tasks.map((t) => t.report).filter((r) => r && r !== '{}');
  const outputs = snap.steps.map((s) => s.output).filter(Boolean);
  const lead = snap.chat.filter((c) => c.role === 'agent' && c.ts >= sentFrom).map((c) => c.text);
  return [...said, ...reports, ...outputs, ...lead].join('\n\n');
}

const sumTokens = (parts: { tokens: number }[]) => parts.reduce((sum, one) => sum + one.tokens, 0);
function contextOf(row: ContextRow) {
  const parsed = measured.safeParse(JSON.parse(row.context));
  if (!parsed.success) return null;
  const { total, systemTools, mcpTools, parts } = parsed.data;
  const loaded = mcpTools.filter((one) => one.loaded !== false);
  const deferred = mcpTools.filter((one) => one.loaded === false);
  return {
    total,
    builtin_loaded: parts.find((one) => one.name === BUILTIN_PART)?.tokens ?? sumTokens(systemTools.filter((one) => one.loaded !== false)),
    mcp_loaded: sumTokens(loaded),
    mcp_loaded_names: loaded.map((one) => one.name),
    mcp_deferred: deferred.length,
    parts: Object.fromEntries(parts.map((one) => [one.name, one.tokens])),
  };
}

export function startingContexts(snap: Snapshot) {
  const firstOfKind: Record<string, NonNullable<ReturnType<typeof contextOf>>> = {};
  for (const row of snap.contexts) {
    if (firstOfKind[row.kind]) continue;
    const one = contextOf(row);
    if (one) firstOfKind[row.kind] = one;
  }
  return firstOfKind;
}

export function lessonsOf(snap: Snapshot) {
  const lines = snap.events.filter((e) => e.kind === 'system' && e.actor === 'dock').map((e) => e.text);
  return {
    runs: snap.runs.filter((run) => run.kind === 'learning').length,
    saved: lines.flatMap((line) => LESSONS_SAVED.exec(line)?.[1]?.split(', ') ?? []),
    nothing: lines.filter((line) => LESSONS_NOTHING.test(line)).length,
    changes: snap.skill_changes.map((change) => `${change.op} ${change.skill}/${change.file} by ${change.actor}: ${change.why}`),
  };
}
