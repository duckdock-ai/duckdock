import type { Held } from '../shapes/stepResult.shared.js';
import type { RunFailed } from '../db.js';
import type { Opened } from '../places/place.js';
import { z } from 'zod';
import { announce, type Lifecycle } from '../platform/lifecycle.js';
import { stepEnds } from './flow.js';
import { type StepType } from './steps.js';
import { type RunOutcome } from './runtools.js';
import { type ToolContext } from '../knowledge/memory.js';
import { type AgentEvent, type AgentRuntime, type RunSpec } from '../agents/adapters/types.js';
import { getTask, inputLeft, releaseRun, setTask, stillHeld, type Agent, type RunHold, type Pipeline, type Project, type Stage, type Task } from '../db.js';
import type { Pulse } from '../agents/pulse.shared.js';
import type { RunSpend } from '../agents/runSpend.js';
import type { PlanItem } from '../agents/plan.shared.js';
import type { Decisions } from './decisions.js';

export const agentSessions = z.record(z.string(), z.object({ id: z.string() }));
type AgentSession = z.infer<typeof agentSessions>[string];
export interface Active { abort: AbortController; runId: string; detached: boolean; timedOut: boolean; listens?: boolean; steered?: boolean }
const active = new Map<string, Set<Active>>();
export function track(taskId: string, state: Active) { active.set(taskId, (active.get(taskId) ?? new Set()).add(state)); }
export function untrack(taskId: string, state: Active) {
  const all = active.get(taskId);
  all?.delete(state);
  if (!all?.size) active.delete(taskId);
}
type RunEnd = Exclude<Lifecycle['runOver']['how'], 'done'>;
function dropRuns(taskId: string): boolean {
  const all = [...(active.get(taskId) ?? [])].filter((a) => !a.detached);
  for (const a of all) {
    a.detached = true;
    a.abort.abort();
  }
  return all.length > 0;
}
export function endRun(taskId: string, how: RunEnd = 'stopped', whole = how === 'deleted'): boolean {
  const live = dropRuns(taskId);
  const task = getTask(taskId);
  const waits = task?.status === 'running' && !!task.wake;
  if (!live && !waits && !whole) return false;
  if (waits) setTask(taskId, { wake: null }, false);
  if (waits && !live) stepEnds(taskId, { status: 'stopped' });
  announce('runOver', { taskId, how });
  return true;
}
export const stopRun = (taskId: string): boolean => endRun(taskId);
const listening = (taskId: string) => [...(active.get(taskId) ?? [])].filter((a) => !a.detached && a.listens);
export const steerable = (taskId: string): boolean => listening(taskId).length > 0;
export const steeredNow = (taskId: string): boolean => listening(taskId).some((a) => a.steered === true);
export function steer(taskId: string): boolean {
  const open = listening(taskId);
  for (const a of open) a.steered = true;
  return open.length > 0;
}
export function takeSteered(taskId: string, state: Active): string[] {
  if (!state.steered) return [];
  state.steered = false;
  const waiting = getTask(taskId)?.pending_input ?? '';
  if (!waiting.trim()) return [];
  setTask(taskId, { pending_input: inputLeft(taskId, waiting) }, false);
  return [waiting.trim()];
}
export interface Place { project: Project; pipeline: Pipeline; stage: Stage; runId: string | null; token: string }
export const holdOf = (at: Pick<Place, 'stage' | 'token'>): RunHold => ({ token: at.token, stage_id: at.stage.id });
export function goAgain(taskId: string, at: Pick<Place, 'stage' | 'token'>, change: Partial<Task> = {}): boolean {
  if (!stillHeld(taskId, holdOf(at))) return false;
  releaseRun(taskId, at.token);
  setTask(taskId, { status: 'ready', activity: '', ...change });
  return true;
}
interface ToolCall { id: number; detail: object }
export interface RunPlan { items: PlanItem[]; event: number | null; open: Map<string, { name: string; input: unknown }> }
export interface AgentRun {
  task: Task;
  at: Place;
  type: StepType;
  state: Active;
  pulse: Pulse | null;
  spend: RunSpend;
  parked?: string;
  ok: boolean;
  error: string;
  lastMessage: string;
  outOfTurns?: number;
  turnsSummary?: string;
  outcome: RunOutcome;
  worktree: string;
  place?: Opened;
  closePlace?: () => void;
  inPlace?: boolean;
  guardOnly?: boolean;
  closeBridge: () => void;
  calls: Map<string, ToolCall>;
  called: number;
  browserWrote?: string[];
  lastCall?: ToolCall;
  plan?: RunPlan;
  limited?: boolean;
  limitNoted?: Promise<unknown>;
  refused?: string;
  refusedFor?: string;
  heldAtStart?: Held;
  decisions?: Decisions;
  failure?: string;
  connectionId?: string | null;
  failed?: RunFailed | null;
  research?: { on: string; own: string };
  webRead?: boolean;
}

export interface Started { agent: Agent; sessionKey: string; session: AgentSession | null; stream: AsyncIterable<AgentEvent>; port: number; connectionId: string; again: Again }
export interface Again { runtime: AgentRuntime; spec: RunSpec; ctx: ToolContext }
