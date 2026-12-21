import { getProject, type Stage, type Task } from '../db.js';
import { routeIfAny, stepsAhead } from './dispatcher.js';
import { stageAt } from './route.js';
import { skipped, stageHas, stepType } from './steps.js';
import { lendHas, lendValue } from './stepText.js';
import { taskScore } from '../projects/score.js';
import { openByPerson } from '../people/people.ee.js';

const YES = 'yes';
const NO = 'no';
const said = (value: boolean): string => (value ? YES : NO);
const everyStage = (stages: Stage[]): Stage[] => stages.flatMap((stage) => [stage, ...everyStage(stage.members ?? [])]);

export function delivers(task: Task): boolean {
  const project = getProject(task.project_id);
  return !!project && stepsAhead(task, project).some((stage) => stepType(stage.kind)?.delivers === true);
}

function hasStep(task: Task, kind: string): boolean {
  const project = getProject(task.project_id);
  const route = routeIfAny(task);
  return !!project && !!route && everyStage(route.stages).some((stage) => stageHas(stage, kind) && !skipped(stage, project));
}

lendValue('task.delivers', (task) => said(delivers(task)));
lendValue('task.step', (task) => { const route = routeIfAny(task); return (route && stageAt(route, task.stage_id)?.name) ?? ''; });
lendValue('task.score', (task) => taskScore(task)?.outcome ?? '');
lendValue('task.score.returns', (task) => { const score = taskScore(task); return score ? String(score.returns) : ''; });
lendValue('task.score.cost', (task) => { const score = taskScore(task); return score ? String(score.weighted) : ''; });
lendValue('task.open', (task) => said(openByPerson(task.id)));
lendHas((task, kind) => said(hasStep(task, kind)));
