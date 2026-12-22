import { addEvent, inputAdded, listEvents, type Agent, type Task } from '../db.js';
import { listModels } from '../agents/models.js';
import { MODEL_ALIASES } from '../agents/prices.js';
import type { Place } from '../agents/connections.js';
import { serviceRun } from '../settings/config.js';
import { m } from '../platform/i18n.js';
import { AgentRun, goAgain } from './agentRun.js';

const CLAUDE_CODE = 'claude-code';
const RESEARCHER_ROLE = 'researcher';
export const WEB_TOOLS: ReadonlySet<string> = new Set(['WebFetch', 'WebSearch']);
export const MOVE_REASON = { web: 'web', turns: 'turns', noReport: 'no_report', failed: 'failed' } as const;
type MoveReason = (typeof MOVE_REASON)[keyof typeof MOVE_REASON];
export const RESEARCH_MOVED = 'research_moved';
const movedUp = (taskId: string): boolean => listEvents(taskId).some((event) => event.detail === RESEARCH_MOVED);

const usesResearchRole = (agent: Pick<Agent, 'role' | 'model'>): boolean => agent.role === RESEARCHER_ROLE && !agent.model;

async function served(place: Place, model: string): Promise<string | null> {
  if (place.runtime === CLAUDE_CODE) return model;
  const wanted = MODEL_ALIASES[model] ?? model;
  return (await listModels(place.connection.runtime, place.connection.id)).some((one) => one.id === wanted) ? wanted : null;
}

export async function researchModel(agent: Agent, task: Pick<Task, 'id'>, place: Place): Promise<{ model: string; own: string | null }> {
  if (!usesResearchRole(agent) || movedUp(task.id)) return { model: place.model, own: null };
  const chosen = serviceRun('research', { model: place.model, connectionId: place.connection.id }).model;
  if (!chosen || chosen === place.model) return { model: place.model, own: null };
  const model = await served(place, chosen).catch((error: unknown) => {
    addEvent(task.id, 'system', 'dock', m().researchModelUnchecked(chosen, place.model, error instanceof Error ? error.message : String(error)));
    return null;
  });
  return model ? { model, own: place.model } : { model: place.model, own: null };
}

export function moveReasonOf(run: Pick<AgentRun, 'outOfTurns' | 'ok' | 'limited' | 'refused' | 'parked' | 'outcome' | 'webRead'>): MoveReason | null {
  if (run.outOfTurns) return MOVE_REASON.turns;
  if (!run.ok) return run.limited || run.refused || run.parked ? null : MOVE_REASON.failed;
  if (!run.outcome.result) return MOVE_REASON.noReport;
  return run.webRead ? MOVE_REASON.web : null;
}

export function movesUp(task: Task, run: AgentRun): boolean {
  const small = run.research;
  if (!small || movedUp(task.id) || run.state.detached) return false;
  const reason = moveReasonOf(run);
  if (!reason) return false;
  addEvent(task.id, 'system', 'dock', m().researchMoved(small.on, small.own, m().researchReason[reason]), { runId: run.state.runId, detail: RESEARCH_MOVED });
  return goAgain(task.id, run.at, { pending_input: inputAdded(task.id, m().researchMovedInput(m().researchReason[reason])) });
}
