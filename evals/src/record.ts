import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { queueShape } from './lib/queue.js';

export const spendShape = z.object({ runs: z.number(), fresh_in: z.number(), cache_read: z.number(), cache_write: z.number(), cache_write_hour: z.number(), out: z.number(), weighted: z.number(), run_s: z.number() });
export type Spend = z.infer<typeof spendShape>;

export const stepShape = z.object({ name: z.string(), kind: z.string(), status: z.string(), outcome: z.string().nullable(), seconds: z.number() });

export const contextShape = z.object({ total: z.number(), builtin_loaded: z.number(), mcp_loaded: z.number(), mcp_loaded_names: z.array(z.string()), mcp_deferred: z.number(), parts: z.record(z.string(), z.number()) });
export type StartingContext = z.infer<typeof contextShape>;
export const lessonsShape = z.object({ runs: z.number(), saved: z.array(z.string()), nothing: z.number(), changes: z.array(z.string()) });
export const noLessons = (): z.infer<typeof lessonsShape> => ({ runs: 0, saved: [], nothing: 0, changes: [] });

export const draftCallShape = z.object({ command: z.string(), input: z.record(z.string(), z.unknown()) });
export type DraftCall = z.infer<typeof draftCallShape>;

export const SKIPPED_FILE = 'skipped.runtimes';

export const OUTCOMES = ['done', 'review_loop', 'blocked', 'timeout', 'no_task', 'route_only', 'drafted', 'no_draft', 'infra'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const recordShape = z.object({
  arm: z.string(),
  runtime: z.string(),
  model: z.string(),
  checkout: z.string(),
  commit: z.string(),
  task: z.string(),
  rep: z.number(),
  score: z.number(),
  notes: z.array(z.string()),
  error: z.string().nullable(),
  outcome: z.enum(OUTCOMES),
  wall_s: z.number(),
  weighted: z.number(),
  run_runtimes: z.record(z.string(), z.number()),
  turns: z.number(),
  tool_calls_total: z.number(),
  tool_counts: z.record(z.string(), z.number()),
  lead_tool_counts: z.record(z.string(), z.number()),
  spend: z.object({ total: spendShape, by_kind: z.record(z.string(), spendShape) }),
  route: z.string().nullable(),
  route_event: z.string().nullable(),
  steps: z.array(stepShape),
  verdicts: z.array(z.string()),
  returns: z.number(),
  approvals: z.number(),
  user_roundtrips: z.number(),
  manual_starts: z.number(),
  tasks_created: z.number(),
  delivered: z.boolean(),
  changed_files: z.array(z.string()),
  answer: z.string(),
  contexts: z.record(z.string(), contextShape).default({}),
  lessons: lessonsShape.default(noLessons),
  drafts: z.array(draftCallShape).default([]),
  queue: queueShape.nullable().default(null),
});
export type CellRecord = z.infer<typeof recordShape>;

export const readRecord = (path: string): CellRecord | null => {
  try { return recordShape.parse(JSON.parse(readFileSync(path, 'utf8'))); } catch { return null; }
};

export const zeroSpend = (): Spend => ({ runs: 0, fresh_in: 0, cache_read: 0, cache_write: 0, cache_write_hour: 0, out: 0, weighted: 0, run_s: 0 });
export const addSpend = (a: Spend, b: Spend): Spend => ({ runs: a.runs + b.runs, fresh_in: a.fresh_in + b.fresh_in, cache_read: a.cache_read + b.cache_read, cache_write: a.cache_write + b.cache_write, cache_write_hour: a.cache_write_hour + b.cache_write_hour, out: a.out + b.out, weighted: a.weighted + b.weighted, run_s: a.run_s + b.run_s });
export const spendTotal = (s: Spend) => s.fresh_in + s.cache_read + s.cache_write + s.out;

