import { takeNotes } from './stepNotes.js';
import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { projectProperties, readableProps } from '../fields/properties.js';
import { taskValues } from '../fields/taskExtensions.js';
import { type StepContract } from '../knowledge/memory.js';
import { getAgent, getTask, listEvents, taskCriteria, type Stage, type Task } from '../db.js';
import { stageAll } from '../platform/git.js';
import { getLanguage, m } from '../platform/i18n.js';
import { COMMENT } from '../shapes/taskComments.shared.js';
import { startBrief } from '../fields/inputFiles.js';
import { fieldsOf } from '../platform/fields.shared.js';
import { AgentRun } from './agentRun.js';
import { neededBrief } from './handoff.js';

function accepted(task: Task): string {
  const list = (of: Pick<Task, 'criteria'>) => taskCriteria(of).map((c) => `- ${c.text}`).join('\n');
  const story = task.parent_id ? getTask(task.parent_id) : undefined;
  const own = list(task);
  const parts = [own ? `## ${m().criteriaTitle}\n${own}` : '', story ? `${m().storyBrief(story.title)}${list(story) ? `\n${list(story)}` : ''}` : ''];
  return parts.filter(Boolean).join('\n\n');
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
export async function promptFor(run: AgentRun, fresh: Task, sessionId: string | null): Promise<string> {
  const { task, at: { project }, type } = run;
  const stated = Object.entries(readableProps(projectProperties(project), taskValues(fresh))).map(([k, v]) => `${k}: ${v}`).join(' · ');
  const described = [stated, startBrief(fresh, run.at.pipeline.inputs, getLanguage()), fresh.description, accepted(fresh), sessionId ? '' : neededBrief(fresh), commentsBrief(fresh.id), outputBrief(askedOutput(run.at.stage), getLanguage())].filter(Boolean).join('\n\n');
  const notes = takeNotes(task.id, [run.at.stage.name, getAgent(run.at.stage.agent_id)?.name ?? '']);
  const input = [notes, run.part?.input ?? fresh.pending_input.trim()].filter(Boolean).join('\n\n');
  if (type.readOnly !== true) return sessionId ? input || m().workContinue : m().workFirst(fresh.title, described, input);
  const base = run.part?.base ?? await stageAll(project, run.worktree);
  const said = listEvents(task.id).filter((e) => e.kind === 'user').map((e) => `- ${e.text}`).join('\n');
  const ask = m()[type.ask ?? 'verdictAsk'];
  const how = `${m()[type.how ?? 'reviewHow'](base)}${said ? `\n\n${m().operatorSaid}\n${said}` : ''}`;
  return sessionId ? m().reviewAgain(how, input, ask) : m().reviewFirst(fresh.title, described, how, input, ask);
}
