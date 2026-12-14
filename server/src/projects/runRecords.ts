import { z } from 'zod';
import { listEvents, runDetailsOf, runRowsOf, type RunDetails, type RunRow, type TaskEvent } from '../db.js';
import { readJson } from '../platform/stored.js';

export const FAILED_OUTPUT_CHARS = 300;
const TOOL_EVENT = 'tool';
const SUBAGENT_EVENT = 'subagent';

const toolDetail = z.object({ tool: z.string(), ok: z.boolean().optional(), ms: z.number().optional(), output: z.string().optional() });
const subagentDetail = z.object({
  subagent: z.string(), model: z.string(), tools: z.number(), ms: z.number(),
  tokens_in: z.number(), tokens_out: z.number(), cache_read: z.number(), cache_write: z.number(), cache_write_hour: z.number(), weighted: z.number(),
});

export interface ToolTime { tool: string; calls: number; failed: number; ms_total: number; ms_max: number }
export interface FailedCall { tool: string; call: string; ms: number | null; output: string }
export type SubagentRecord = z.infer<typeof subagentDetail>;
export interface RunRecord {
  id: string; kind: string; agent: string; runtime: string; model: string; status: string; started: number; ended: number | null;
  tokens: { tokens_in: number; tokens_out: number; cache_read: number; cache_write: number; cache_write_hour: number; fresh: number; weighted: number };
  tools: ToolTime[]; failed_calls: FailedCall[]; subagents: SubagentRecord[]; details: RunDetails;
  prompt_hash: string; prompt_changed: boolean;
}

function toolTimes(calls: { detail: z.infer<typeof toolDetail> }[]): ToolTime[] {
  const by = new Map<string, ToolTime>();
  for (const { detail } of calls) {
    const one = by.get(detail.tool) ?? { tool: detail.tool, calls: 0, failed: 0, ms_total: 0, ms_max: 0 };
    one.calls += 1;
    if (detail.ok === false) one.failed += 1;
    one.ms_total += detail.ms ?? 0;
    one.ms_max = Math.max(one.ms_max, detail.ms ?? 0);
    by.set(detail.tool, one);
  }
  return [...by.values()].sort((a, b) => b.ms_total - a.ms_total);
}

function promptChanged(run: RunRow, before: RunRow[]): boolean {
  const last = before.findLast((one) => one.agent_name === run.agent_name && one.kind === run.kind && one.prompt_hash);
  return !!run.prompt_hash && !!last && last.prompt_hash !== run.prompt_hash;
}

function recordOf(run: RunRow, events: TaskEvent[], before: RunRow[]): RunRecord {
  const calls = events.filter((e) => e.kind === TOOL_EVENT).flatMap((e) => { const detail = readJson(e.detail, toolDetail); return detail ? [{ event: e, detail }] : []; });
  const failed = calls.filter((c) => c.detail.ok === false).map((c) => ({ tool: c.detail.tool, call: c.event.text, ms: c.detail.ms ?? null, output: (c.detail.output ?? '').slice(0, FAILED_OUTPUT_CHARS) }));
  const subagents = events.filter((e) => e.kind === SUBAGENT_EVENT).flatMap((e) => { const one = readJson(e.detail, subagentDetail); return one ? [one] : []; });
  const fresh = Math.max(0, run.tokens_in - run.cache_read - run.cache_write);
  return {
    id: run.id, kind: run.kind, agent: run.agent_name, runtime: run.runtime, model: run.model, status: run.status, started: run.started, ended: run.ended,
    tokens: { tokens_in: run.tokens_in, tokens_out: run.tokens_out, cache_read: run.cache_read, cache_write: run.cache_write, cache_write_hour: run.cache_write_hour, fresh, weighted: run.weighted },
    tools: toolTimes(calls), failed_calls: failed, subagents, details: runDetailsOf(run),
    prompt_hash: run.prompt_hash, prompt_changed: promptChanged(run, before),
  };
}

export function runRecords(taskId: string): RunRecord[] {
  const events = listEvents(taskId);
  const rows = runRowsOf(taskId);
  return rows.map((run, at) => recordOf(run, events.filter((e) => e.run_id === run.id), rows.slice(0, at)));
}
