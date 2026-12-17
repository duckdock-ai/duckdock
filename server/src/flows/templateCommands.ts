import { z } from 'zod';
import { actorName, CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { createPipeline, getPipeline, listAgents, type Agent, type PipelineEdge, type Stage } from '../db.js';
import { byAgent } from '../shapes/performers.shared.js';
import { TASK_AGENT } from '../shapes/steps.shared.js';
import { publishFlow } from './flow.js';
import { stepType } from './steps.js';
import { SHIPPED_PIPELINES, type PipelineTemplate, type TemplateStep } from './shippedPipelines.js';

const MAX_NAME_CHARS = 80;

function shownTemplate(template: PipelineTemplate) {
  const words = m().pipelineTemplates[template.key];
  return { key: template.key, name: words?.name ?? template.key, purpose: words?.purpose ?? '', steps: template.steps.map((one) => ({ id: one.id, name: words?.steps[one.id] ?? one.id, kind: one.kind })), lines: template.lines };
}

function agentFor(step: TemplateStep, agents: Agent[], given: Record<string, string>): string {
  if (!byAgent(stepType(step.kind))) return '';
  const asked = given[step.id];
  const named = asked ? agents.find((one) => one.id === asked || one.name === asked) : undefined;
  if (asked && !named) throw new CommandError('invalid', m().templateAgentUnknown(step.id, asked));
  if (!named && step.byTask) return TASK_AGENT;
  const byRole = step.role ? agents.find((one) => one.role === step.role) : undefined;
  const fitting = agents.find((one) => (one.read_only === 1) === (step.reads === true));
  const agent = named ?? byRole ?? fitting ?? agents[0];
  if (!agent) throw new CommandError('invalid', m().noAgents);
  return agent.id;
}

function stagesOf(template: PipelineTemplate, given: Record<string, string>): Stage[] {
  const words = m().pipelineTemplates[template.key];
  const agents = listAgents();
  return template.steps.map((one) => {
    const ask = words?.asks[one.id];
    const settings = { ...one.settings, ...(ask ? { ask } : {}) };
    return { id: one.id, name: words?.steps[one.id] ?? one.id, kind: one.kind, agent_id: agentFor(one, agents, given), ...(Object.keys(settings).length ? { settings } : {}), ...(one.limits ? { limits: one.limits } : {}) };
  });
}

export const pipelineTemplates = define({
  name: 'pipeline.templates',
  effect: 'read',
  description: 'The pipelines DuckDock ships as templates, such as a council of models (several agents answer at once, judges vote on the answers without knowing who wrote them, one step writes the final answer) and three reviewers at once. A template is only data made of the same ducks a person can use; pipeline.from_template makes an own copy that can be changed.',
  input: z.object({}),
  run: () => SHIPPED_PIPELINES.map(shownTemplate),
});

export const pipelineFromTemplate = define({
  name: 'pipeline.from_template',
  effect: 'write',
  lead: 'draft',
  description: 'Make a new pipeline from a shipped template (see pipeline.templates). The copy is an ordinary pipeline: every duck, line and setting can be changed afterwards. Agents are given by step id in agents. A step left out that a template leaves to the task (the work step of three reviewers, code → pull request → watch, decision and spike) is worked by the agent chosen for each task; any other step left out gets an agent that only reads for a reading step and one that writes for a writing step.',
  input: z.object({
    template: z.string().describe('The key of the template'),
    name: z.string().trim().min(1).max(MAX_NAME_CHARS).optional().describe('The name of the new pipeline; the template name when left out'),
    agents: z.record(z.string(), z.string()).optional().describe('Agent id or name by step id'),
  }),
  run: ({ template: key, name, agents }, actor) => {
    const template = SHIPPED_PIPELINES.find((one) => one.key === key);
    if (!template) throw new CommandError('not_found', m().templateMissing(key));
    const stages = stagesOf(template, agents ?? {});
    const edges: PipelineEdge[] = template.lines.map((one) => ({ ...one }));
    const shown = shownTemplate(template);
    const made = createPipeline({ name: name ?? shown.name, purpose: shown.purpose, stages, edges, ...(template.inputs ? { inputs: template.inputs } : {}) });
    publishFlow(made.id, actorName(actor));
    return getPipeline(made.id) ?? made;
  },
});
