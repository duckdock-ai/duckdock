import { z } from 'zod';
import { MAX_SUBAGENTS } from '../agents/subagents.shared.js';
import { MAX_ANSWER_HOURS, ON_FAIL } from '../shapes/outcomes.shared.js';
import { MAX_STEP_MINUTES, MAX_TRIES, MAX_WAIT_SECONDS } from '../shapes/pipeline.shared.js';

export const stepPolicy = z.object({
  tries: z.number().int().min(1).max(MAX_TRIES).optional().describe('How many times the step is performed before its failure counts'),
  wait_seconds: z.number().int().min(0).max(MAX_WAIT_SECONDS).optional().describe('Pause before the next try'),
  timeout_minutes: z.number().int().min(1).max(MAX_STEP_MINUTES).optional().describe('How long one try may take; only for step types that can be stopped'),
  off: z.boolean().optional().describe('Turn the step off without deleting it: tasks pass it by its line "pass"; only for steps DuckDock performs that can end with pass'),
  alone: z.boolean().optional().describe('Only one task of the project on this step at a time, for steps such as a deploy; the next waits in the queue'),
  answer_hours: z.number().int().min(1).max(MAX_ANSWER_HOURS).optional().describe('For a person\'s step: how many hours to wait for a decision before the task leaves by the outcome no_answer'),
  on_fail: z.enum(ON_FAIL).optional().describe('After the last failed try: stop for a person, go on as if the step had passed, or leave by the error outcome to a step that handles it'),
});
const MAX_TOOL_SLUG_CHARS = 80;
const MAX_STEP_TOOLS = 50;
export const stepLimits = z.object({
  files: z.enum(['read']).optional().describe('The step may only read the files of the task, whatever its type allows'),
  network: z.enum(['local']).optional().describe('The step reaches only this machine; it runs isolated even when the project is not'),
  browser: z.enum(['off']).optional().describe('The step gets no browser even when its agent has one'),
  tools: z.array(z.string().max(MAX_TOOL_SLUG_CHARS)).max(MAX_STEP_TOOLS).optional().describe('Slugs of the tool servers the step may use; an empty list means none, leaving it out means all'),
  subagents: z.number().int().min(0).max(MAX_SUBAGENTS).optional().describe(`How many sub-agents one run of the step may start (the Agent tool), 0 to ${MAX_SUBAGENTS}; leaving it out takes the agent's own setting, which is 0, off, unless changed; 0 here also keeps out the agents of the project's plugins`),
});
