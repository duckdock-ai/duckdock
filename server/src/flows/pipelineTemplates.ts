import { z } from 'zod';
import { listAgents, type Pipeline } from '../db.js';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { WATCH_DEFAULTS, WATCH_SETTINGS } from '../shapes/pullWatch.shared.js';
import { STEP } from '../shapes/steps.shared.js';
import { pipelineSave } from './pipelineCommands.js';

const CODER_ROLE = 'coder';
interface TemplateStep { type: string; byCoder?: boolean; settings?: Record<string, string> }
interface PipelineTemplate { key: string; steps: TemplateStep[] }

const watchSettings = {
  [WATCH_SETTINGS.days]: WATCH_DEFAULTS.days, [WATCH_SETTINGS.pushes]: WATCH_DEFAULTS.pushes, [WATCH_SETTINGS.repeats]: WATCH_DEFAULTS.repeats,
  [WATCH_SETTINGS.protectedFiles]: WATCH_DEFAULTS.protectedFiles, [WATCH_SETTINGS.toPerson]: WATCH_DEFAULTS.toPerson, [WATCH_SETTINGS.flaky]: WATCH_DEFAULTS.flaky,
};

export const PIPELINE_TEMPLATES: PipelineTemplate[] = [
  { key: 'code_pr_watch', steps: [{ type: STEP.work, byCoder: true }, { type: STEP.check }, { type: STEP.pull }, { type: STEP.watch, settings: watchSettings }] },
];

const coder = () => { const coders = listAgents().filter((agent) => agent.read_only !== 1); return coders.find((agent) => agent.role === CODER_ROLE) ?? coders[0]; };
const stepName = (type: string): string => m().templateStepNames[type] ?? type;

export const pipelineTemplates = define({
  name: 'pipeline.templates',
  effect: 'read',
  description: 'The pipelines DuckDock ships as templates, made only of ordinary steps: each with its key, name, what it is for and its steps. pipeline.from_template makes an editable pipeline from one.',
  input: z.object({}),
  run: () => PIPELINE_TEMPLATES.map((one) => ({ key: one.key, name: m().templateName(one.key), purpose: m().templatePurpose(one.key), steps: one.steps.map((step) => ({ type: step.type, name: stepName(step.type) })) })),
});

export const pipelineFromTemplate = define({
  name: 'pipeline.from_template',
  lead: 'ask',
  effect: 'write',
  description: 'Make a pipeline from a shipped template (see pipeline.templates). The steps that an agent performs get your first agent that changes code. The result is an ordinary pipeline: view it, change it, drop steps.',
  input: z.object({ key: z.string(), name: z.string().trim().optional() }),
  run: (input, actor): Pipeline => {
    const template = PIPELINE_TEMPLATES.find((one) => one.key === input.key);
    if (!template) throw new CommandError('not_found', m().templateUnknown(input.key));
    const agent = coder();
    if (template.steps.some((step) => step.byCoder) && !agent) throw new CommandError('invalid', m().noAgents);
    const steps = template.steps.map((step) => ({ name: stepName(step.type), type: step.type, ...(step.byCoder && agent ? { agent: agent.name } : {}), ...(step.settings ? { settings: step.settings } : {}) }));
    return pipelineSave.run(pipelineSave.input.parse({ name: input.name || m().templateName(template.key), purpose: m().templatePurpose(template.key), steps }), actor);
  },
});
