import { takeNotes } from './stepNotes.js';
import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { projectProperties, readableProps } from '../fields/properties.js';
import { taskValues } from '../fields/taskExtensions.js';
import { type StepContract } from '../knowledge/memory.js';
import { BRIEF_FIELDS, getAgent, getTask, listEvents, taskBrief, taskCriteria, taskSpentWeighted, type BriefField, type Pipeline, type Project, type Stage, type Task } from '../db.js';
import { PASS, skipped } from './steps.js';
import { policyOf } from './stepPolicy.js';
import { MINUTE_MS } from '../platform/units.js';
import { stageAll } from '../platform/git.js';
import { LANGUAGE, m } from '../platform/i18n.js';
import { COMMENT } from '../shapes/taskComments.shared.js';
import { startBrief } from '../fields/inputFiles.js';
import { fieldsOf } from '../platform/fields.shared.js';
import { AgentRun } from './agentRun.js';
import { neededBrief } from './handoff.js';
import { pastAttempts } from './pastAttempts.js';
import { earlierBrief, earlierFindings, verdictKindOf } from './reviewRounds.js';
import { decisionsBrief } from './decisions.js';
import { claimsBrief } from './reportLinks.js';

const criteriaList = (of: Pick<Task, 'criteria'>) => taskCriteria(of).map((c) => `- ${c.text}`).join('\n');
function epicPart(epic: Task | undefined): string {
  if (!epic) return '';
  const goals = criteriaList(epic);
  return goals ? `## ${m().epicCriteriaTitle(epic.title)}\n${goals}\n\n${m().epicCriteriaNote}` : m().epicBrief(epic.title);
}
function accepted(task: Task): string {
  const own = criteriaList(task);
  const parts = [own ? `## ${m().criteriaTitle}\n${own}` : '', epicPart(task.parent_id ? getTask(task.parent_id) : undefined)];
  return parts.filter(Boolean).join('\n\n');
}
const BRIEF_TITLES: Record<BriefField, string> = { objective: 'Objective', deliver: 'Deliver', scope: 'Where you may change things (change nothing outside it; if the work needs more, say so in your report)', check: 'How the result is checked' };
export function briefText(task: Pick<Task, 'brief'>): string {
  const brief = taskBrief(task);
  const rows = BRIEF_FIELDS.filter((field) => brief[field].trim()).map((field) => `${BRIEF_TITLES[field]}: ${brief[field].trim()}`);
  return rows.length ? `## Brief\n${rows.join('\n')}` : '';
}
const BRIEF_COMMENTS = 10;
function commentsBrief(taskId: string): string {
  const comments = listEvents(taskId).filter((e) => e.kind === COMMENT).slice(-BRIEF_COMMENTS);
  return comments.length ? m().commentsBrief(comments.map((e) => `- ${e.actor}: ${e.text}`).join('\n')) : '';
}
const ON = 'on';
const OFF = 'off';
export const contractBrief = (contract: StepContract): string => [contract.doubt ? m().contractDoubt : '', contract.marks ? m().contractMarks : ''].filter(Boolean).join('\n');
export const learnsFrom = (stage: Stage): boolean => stage.settings?.lessons !== OFF;
export const contractOf = (stage: Stage): StepContract => ({ doubt: stage.settings?.doubt === ON, marks: stage.settings?.marks === ON });
export const askedOutput = (stage: Stage): Record<string, unknown> | null => readJson(stage.settings?.output ?? '', z.record(z.string(), z.unknown()).nullable(), null);
function outputBrief(form: Record<string, unknown> | null, language: string): string {
  const fields = fieldsOf(form, language);
  return fields.length ? m().outputAsked(fields.map((field) => `- ${field.id} (${field.kind}${field.required ? ', required' : ''}): ${field.title}${field.description ? ` — ${field.description}` : ''}`).join('\n')) : '';
}
const startedAt = (at: number): string => { const day = new Date(at); return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')} ${String(day.getHours()).padStart(2, '0')}:${String(day.getMinutes()).padStart(2, '0')}`; };
export function limitsLine(run: Pick<AgentRun, 'task' | 'at'>, turns: number, at: number): string {
  const budget = run.at.project.task_budget_tokens;
  return m().stepLimits({ started: startedAt(at), turns, minutes: policyOf(run.at.stage).timeoutMs / MINUTE_MS, budget, left: budget > 0 ? Math.max(0, budget - taskSpentWeighted(run.task.id)) : 0 });
}
export function routeLine(project: Project, pipeline: Pick<Pipeline, 'name' | 'stages' | 'edges'>, stage: Stage): string {
  const named = (one: Stage) => `${one.name} (${one.kind})`;
  const seen = new Set([stage.id]);
  const after: string[] = [];
  let frontier = [stage.id];
  while (frontier.length) {
    const next = [...new Set(pipeline.edges.filter((edge) => edge.on === PASS && frontier.includes(edge.from)).map((edge) => edge.to))].filter((id) => !seen.has(id));
    next.forEach((id) => seen.add(id));
    const steps = next.flatMap((id) => pipeline.stages.filter((one) => one.id === id));
    const shown = steps.filter((one) => !skipped(one, project)).map(named);
    if (shown.length) after.push(shown.join(' + '));
    frontier = steps.map((one) => one.id);
  }
  return m().stepRoute(stage.name, stage.kind, pipeline.name, after.join(' → '));
}
type BriefPlace = Pick<AgentRun['at'], 'project' | 'pipeline' | 'stage'>;
export function taskStatement(fresh: Task, at: BriefPlace, now: number, first: boolean): string[] {
  const stated = Object.entries(readableProps(projectProperties(at.project), taskValues(fresh))).map(([k, v]) => `${k}: ${v}`).join(' · ');
  const route = first && fresh.pipeline_id ? routeLine(at.project, at.pipeline, at.stage) : '';
  return [stated, startBrief(fresh, at.pipeline.inputs, LANGUAGE), briefText(fresh), fresh.description, accepted(fresh), first ? neededBrief(fresh) : '', first ? pastAttempts(fresh, at.stage, now) : '', commentsBrief(fresh.id), outputBrief(askedOutput(at.stage), LANGUAGE), route].filter(Boolean);
}
export interface Shown { turns: number; at: number }
export async function promptFor(run: AgentRun, fresh: Task, sessionId: string | null, shown: Shown): Promise<string> {
  const { task, at: { project }, type } = run;
  const limits = sessionId ? '' : limitsLine(run, shown.turns, shown.at);
  const described = [...taskStatement(fresh, run.at, shown.at, !sessionId), limits].filter(Boolean).join('\n\n');
  const notes = takeNotes(task.id, [run.at.stage.name, getAgent(run.at.stage.agent_id)?.name ?? '']);
  const input = [notes, fresh.pending_input.trim()].filter(Boolean).join('\n\n');
  if (type.readOnly !== true) return sessionId ? input || m().workContinue : m().workFirst(fresh.title, described, input);
  const base = await stageAll(project, run.worktree);
  const said = listEvents(task.id).filter((e) => e.kind === 'user').map((e) => `- ${e.text}`).join('\n');
  const ask = m()[type.ask ?? 'verdictAsk'];
  const kind = verdictKindOf(run.at.stage.kind);
  const earlier = kind ? earlierBrief(earlierFindings(task.id, run.at.stage.name, kind)) : '';
  const subject = run.decisions ? m().decisionsHow(base, decisionsBrief(run.decisions)) : m()[type.how ?? 'reviewHow'](base);
  const how = [subject, said ? `${m().operatorSaid}\n${said}` : '', claimsBrief(task.id), earlier].filter(Boolean).join('\n\n');
  return sessionId ? m().reviewAgain(how, input, ask) : m().reviewFirst(fresh.title, described, how, input, ask);
}
