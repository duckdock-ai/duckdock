import { z } from 'zod';
import { getAgent, getPipeline, getProject } from '../db.js';
import { CommandError, forbiddenText, mayManage, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { withEvent } from '../flows/eventNews.js';
import { taskCreate } from './taskCommands.js';

const MAX_NAME_CHARS = 60;
const MAX_TITLE_CHARS = 200;
const MAX_DESCRIPTION_CHARS = 20_000;

export const startFields = {
  id: z.string().optional(), project_id: z.string(), name: z.string().trim().min(1).max(MAX_NAME_CHARS),
  title: z.string().trim().min(1).max(MAX_TITLE_CHARS), description: z.string().max(MAX_DESCRIPTION_CHARS).default(''),
  pipeline_id: z.string().nullish(), agent_id: z.string().nullish(),
};

export const manageStarts = (actor: Actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', forbiddenText()); };

export function checkStartRoute(input: { project_id: string; pipeline_id?: string | null; agent_id?: string | null }): void {
  if (!getProject(input.project_id)) throw new CommandError('not_found', m().taskNeedsProjectAndTitle);
  if (input.pipeline_id && !getPipeline(input.pipeline_id)) throw new CommandError('not_found', m().triggerNoPipeline);
  if (input.agent_id && !getAgent(input.agent_id)) throw new CommandError('not_found', m().agentMissing);
}

interface Start { project_id: string; name: string; title: string; description: string; pipeline_id: string | null; agent_id: string | null }
export function startTask(start: Start, event: Record<string, unknown> | null, actorName: string): string {
  const told = { project_id: start.project_id, title: withEvent(start.title, event).slice(0, MAX_TITLE_CHARS) || start.name, description: withEvent(start.description, event).slice(0, MAX_DESCRIPTION_CHARS), pipeline: start.pipeline_id, agent_id: start.agent_id, start: true };
  return taskCreate.run(taskCreate.input.parse(told), { kind: 'external', name: actorName, unattended: true }).id;
}
