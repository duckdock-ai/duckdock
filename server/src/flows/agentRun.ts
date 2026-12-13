import { z } from 'zod';
import { type StepType } from './steps.js';
import { type RunOutcome } from './runtools.js';
import { type ToolContext } from '../knowledge/memory.js';
import { type AgentEvent, type AgentRuntime, type RunSpec } from '../agents/adapters/types.js';
import { type Agent, type Pipeline, type Project, type Stage, type Task } from '../db.js';
import type { Pulse } from '../agents/pulse.shared.js';

export const agentSessions = z.record(z.string(), z.object({ id: z.string() }));
type AgentSession = z.infer<typeof agentSessions>[string];
export interface Active { abort: AbortController; runId: string; detached: boolean; timedOut: boolean }
const active = new Map<string, Set<Active>>();
export function track(taskId: string, state: Active) { active.set(taskId, (active.get(taskId) ?? new Set()).add(state)); }
export function untrack(taskId: string, state: Active) {
  const all = active.get(taskId);
  all?.delete(state);
  if (!all?.size) active.delete(taskId);
}
export function stopRun(taskId: string) {
  const all = [...(active.get(taskId) ?? [])];
  for (const a of all) {
    a.detached = true;
    a.abort.abort();
  }
  return all.length > 0;
}
export interface Place { project: Project; pipeline: Pipeline; stage: Stage; runId: string | null }
interface ToolCall { id: number; detail: object }
export interface AgentRun {
  task: Task;
  at: Place;
  type: StepType;
  state: Active;
  pulse: Pulse | null;
  part?: Part;
  ok: boolean;
  error: string;
  lastMessage: string;
  outOfTurns?: number;
  outcome: RunOutcome;
  worktree: string;
  closeBridge: () => void;
  calls: Map<string, ToolCall>;
  called: number;
  lastCall?: ToolCall;
  limited?: boolean;
  limitNoted?: Promise<unknown>;
  refused?: string;
}

export interface Part { input: string; base: string; pulses: Map<string, Pulse> }
export interface Started { agent: Agent; sessionKey: string; session: AgentSession | null; stream: AsyncIterable<AgentEvent>; port: number; connectionId: string; again: Again }
export interface Again { runtime: AgentRuntime; spec: RunSpec; ctx: ToolContext }
