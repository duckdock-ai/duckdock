import { epicTasks, getAgent, getMemory, getProject, getTask, listTasks, taskBrief, taskDiagrams, taskReport, type Pipeline, type Project, type Stage, type Task } from '../db.js';
import { routeIfAny } from '../flows/dispatcher.js';
import { stageAt } from '../flows/route.js';
import { limitsLine, taskStatement } from '../flows/stepBrief.js';
import { stepType } from '../flows/steps.js';
import { taskKnowledge, taskPages } from '../knowledge/taskKnowledge.js';
import { pageLink } from '../knowledge/links.shared.js';
import { standardsBrief } from '../knowledge/memory.js';
import { members, mode, roles } from '../people/people.ee.js';
import { m } from '../platform/i18n.js';
import type { PersonRef } from '../platform/command.js';
import { byHuman } from '../shapes/performers.shared.js';
import { stepDeciders } from '../people/deciders.js';
import { taskApprove } from './reviewCommands.js';
import { mapSlice } from '../map/mapSlice.js';
import { isLive, overlapsOf, pathsOf, whereOf } from './overlap.js';
import { areaOf } from '../models/codeMap.shared.js';
import { scopePaths } from '../shapes/touched.shared.js';

const named = (stage: Stage) => `"${stage.name}" (${stage.kind})`;
const decides = (one: { effects: readonly string[] }) => one.effects.includes(taskApprove.effect);
const nameOf = (people: PersonRef[]) => people.map((one) => one.name).join(', ');

function decidersText(): string {
  const people = members().filter(decides);
  const only = people[0];
  if (mode() === 'local' || (only && people.length === 1)) return only ? only.name : m().contextAnyone;
  const allowed = roles().filter(decides);
  if (allowed.length === roles().length) return m().contextAnyone;
  return m().contextRoles(allowed.map((role) => role.name || role.id).join(', '), nameOf(people));
}

function stepDecidersText(stage: Stage): string {
  const deciders = stepDeciders(stage);
  if (deciders.kind === 'anyone') return decidersText();
  const people = nameOf(members().filter((one) => deciders.people.includes(one.id)));
  if (deciders.kind === 'person') return people || m().contextGone;
  return m().contextRoles(deciders.roleName, people);
}

function deciderLines(personSteps: Stage[]): string[] {
  const byWho = new Map<string, Stage[]>();
  for (const stage of personSteps) { const who = stepDecidersText(stage); byWho.set(who, [...(byWho.get(who) ?? []), stage]); }
  return [...byWho].map(([who, steps]) => m().contextDeciders(steps.map(named).join(', '), who));
}

function peopleText(task: Task, pipeline: Pipeline | undefined): string {
  const author = members().find((one) => one.id === task.author);
  const personSteps = (pipeline?.stages ?? []).filter((stage) => byHuman(stepType(stage.kind)));
  return [
    author ? m().contextFor(author.name) : '',
    ...(personSteps.length ? deciderLines(personSteps) : [m().contextNoPersonStep(decidersText())]),
  ].filter(Boolean).join('\n');
}

const reportLines = (task: Task): string[] => {
  const report = taskReport(task);
  return [
    report.work ? m().contextWork(report.work.by, report.work.summary, report.work.unfinished) : '',
    report.review ? m().contextReview(report.review.by, report.review.verdict, report.review.summary) : '',
    report.decided ? m().contextDecided(report.decided.kind, report.decided.text) : '',
  ].filter(Boolean);
};

function epicText(task: Task): string {
  const epic = task.parent_id ? getTask(task.parent_id) : undefined;
  if (!epic) return '';
  const others = epicTasks(epic.id).filter((one) => one.id !== task.id && !one.archived);
  const lines = others.map((one) => [`- [${one.id}] ${one.title} — ${one.status}`, ...reportLines(one).map((line) => `  ${line}`)].join('\n'));
  return m().contextEpic(epic.title, epic.description, lines.join('\n'));
}

function referencesText(project: Project, pages: string[]): string {
  const found = pages.flatMap((id) => { const page = getMemory(id); return page && page.project_id === project.id ? [`- [${page.title}](${pageLink(project.id, page.id)}) [${page.id}]`] : []; });
  return found.length ? m().contextReferences(found.join('\n')) : '';
}

function diagramsText(task: Task, project: Project): string {
  const diagrams = taskDiagrams(task.id);
  return diagrams.length ? m().contextDiagrams(diagrams.map((one) => `- [${one.title}](${pageLink(project.id, one.id)}) [${one.id}]`).join('\n')) : '';
}

function stepText(task: Task, project: Project, pipeline: Pipeline | undefined, now: number): string[] {
  const stage = pipeline ? stageAt(pipeline, task.stage_id) : undefined;
  if (!pipeline || !stage) return [m().contextNoStep, task.description];
  const turns = getAgent(stage.agent_id ?? '')?.max_turns ?? 0;
  const limits = task.run_started && turns ? limitsLine({ task, at: { project, pipeline, stage, runId: null, token: '' } }, turns, task.run_started) : '';
  return [m().contextStep(named(stage)), ...taskStatement(task, { project, pipeline, stage }, now, true), limits];
}

const mapUnavailable = (): string => '';
function tasksByArea(task: Task): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const other of listTasks().filter((one) => one.project_id === task.project_id && one.id !== task.id && isLive(one))) {
    for (const area of new Set(pathsOf(other).map((path) => areaOf(path).id))) found.set(area, [...(found.get(area) ?? []), `[${other.id}] ${other.title}`]);
  }
  return found;
}

async function mapText(task: Task, project: Project): Promise<string> {
  const brief = taskBrief(task);
  const words = [task.title, brief.objective, brief.deliver, brief.scope].filter(Boolean).join(' ');
  const slice = await mapSlice(project, { words, scope: scopePaths(brief.scope ?? ''), tasksByArea: tasksByArea(task) }).catch(mapUnavailable);
  const overlaps = overlapsOf(task).map((pair) => `- [${pair.b.id}] ${pair.b.title}: ${whereOf(pair)}`);
  return [slice, overlaps.length ? m().contextOverlaps(overlaps.join('\n')) : ''].filter(Boolean).join('\n\n');
}

export async function taskContext(taskId: string, now = Date.now()): Promise<string> {
  const task = getTask(taskId);
  const project = task ? getProject(task.project_id) : undefined;
  if (!task || !project) return m().taskNotFound;
  const pipeline = routeIfAny(task);
  const pages = taskPages(task);
  const done = reportLines(task);
  return [
    m().contextTitle(task.title, task.id, task.status),
    ...stepText(task, project, pipeline, now),
    peopleText(task, pipeline),
    epicText(task),
    done.length ? m().contextDone(done.join('\n')) : '',
    diagramsText(task, project),
    await mapText(task, project),
    referencesText(project, pages),
    ...(await taskKnowledge(project.id, task, pages, standardsBrief(project.id).ids)),
  ].filter(Boolean).join('\n\n');
}
