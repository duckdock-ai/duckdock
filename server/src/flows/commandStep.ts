import { setTask, type PipelineEdge, type Stage, type Task } from '../db.js';
import { commandNamed, type Listed } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { ACTION_INPUT } from '../services/services.shared.js';
import { FieldUnread, commandFields, commandInput } from './commandFields.shared.js';
import { byHuman } from '../shapes/performers.shared.js';
import { stepType } from './stepRegistry.js';
import { type StepResult, ends, holds } from '../shapes/stepResult.shared.js';
import { PASS } from './steps.js';
import { STEP } from '../shapes/steps.shared.js';
import { withTask } from './stepText.js';

const OUTPUT_INDENT = 2;
const whyOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Settings = Pick<Stage, 'settings'>;
export function stepCommand(stage: Settings): Listed | undefined {
  const command = commandNamed(stage.settings?.run ?? '');
  return command && command.lead !== 'never' ? command : undefined;
}

export const asksPerson = (command: Listed) => command.effect === 'destructive' || command.lead === 'ask';

export function unconfirmedSteps(stages: Stage[], edges: PipelineEdge[]): { step: string; command: string }[] {
  const confirms = (edge: PipelineEdge) => edge.on === PASS && byHuman(stepType(stages.find((s) => s.id === edge.from)?.kind ?? ''));
  return stages.flatMap((stage) => {
    const command = stage.kind === STEP.own ? stepCommand(stage) : undefined;
    if (!command || !asksPerson(command)) return [];
    const into = edges.filter((edge) => edge.to === stage.id);
    return into.length > 0 && into.every(confirms) ? [] : [{ step: stage.name, command: command.name }];
  });
}

export async function commandStep(task: Task, stage: Stage): Promise<StepResult> {
  const command = stepCommand(stage);
  if (!command) return holds(m().ownStepNotSet(stage.name));
  let asked;
  try { asked = commandInput(commandFields(command.shape()), (id) => withTask(stage.settings?.[`${ACTION_INPUT}${id}`] ?? '', task)); }
  catch (e) { if (e instanceof FieldUnread) return holds(m().ownStepFieldUnread(stage.name, e.field)); throw e; }
  if (asked.missing) return holds(m().actionFieldMissing(stage.name, asked.missing));
  setTask(task.id, { activity: m().ownStepRunning(command.name), heartbeat: Date.now() }, false);
  try {
    const output = await command.run(asked.input, { kind: 'external', name: stage.name });
    return ends(PASS, { note: m().ownStepPassed(stage.name, command.name), output: { command: command.name, passed: true, output: JSON.stringify(output ?? null, null, OUTPUT_INDENT) } });
  } catch (e) { return holds(m().ownStepRefused(stage.name, command.name, whyOf(e))); }
}
