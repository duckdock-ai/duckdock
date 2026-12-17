import { z } from 'zod';
import { epicTasks, getAgent, getPipeline, getProject, getTask, listMemory, listProjects, projectTasks, type MemoryEntry, type Task } from '../db.js';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { DAY_MS } from '../platform/units.js';
import { waitingOf } from '../people/waiting.js';
import { shownState } from '../shapes/taskStates.shared.js';
import { finishedWithin } from './facts.js';
import { STATE_PARTS, workOf, type EpicWork, type ProjectState, type RunningTask, type StateArea, type StateChange, type StateEpic, type StateKnowledge, type StatePage, type StatePart, type StateWork } from './projectState.shared.js';

const CHANGES_DAYS = 7;
const LISTED_DECISIONS = 8;
const LISTED_DIAGRAMS = 12;
const LISTED_CHANGES = 24;
const STATE_VIEW = 'state';

const pageOf = (entry: MemoryEntry): StatePage => ({ id: entry.id, title: entry.title, updated: entry.updated, task_id: entry.task_id });
const newestFirst = (a: { updated: number }, b: { updated: number }) => b.updated - a.updated;

function knowledgeOf(entries: MemoryEntry[]): StateKnowledge {
  const active = entries.filter((entry) => entry.status === 'active');
  const ofKind = (kind: MemoryEntry['kind']) => active.filter((entry) => entry.kind === kind).sort(newestFirst);
  const plan = ofKind('plan')[0];
  const areas = ofKind('area').map((area): StateArea => ({ ...pageOf(area), pages: active.filter((entry) => entry.parent_id === area.id).length })).sort((a, b) => a.title.localeCompare(b.title));
  const decisions = ofKind('decision');
  return { plan: plan ? pageOf(plan) : null, areas, decisions: decisions.slice(0, LISTED_DECISIONS).map(pageOf), decisions_total: decisions.length, diagrams: ofKind('diagram').slice(0, LISTED_DIAGRAMS).map(pageOf) };
}

function changesOf(projectId: string, entries: MemoryEntry[], since: number): StateChange[] {
  const until = Date.now() + 1;
  const done = finishedWithin({ since, until }, projectId).map((f): StateChange => ({ kind: 'done', id: f.id, title: f.title, at: f.at, task_id: f.id, fresh: true }));
  const active = entries.filter((entry) => entry.status === 'active');
  const decisions = active.filter((entry) => entry.kind === 'decision' && entry.created >= since).map((entry): StateChange => ({ kind: 'decision', id: entry.id, title: entry.title, at: entry.created, task_id: entry.task_id, fresh: true }));
  const diagrams = active.filter((entry) => entry.kind === 'diagram' && entry.updated >= since).map((entry): StateChange => ({ kind: 'diagram', id: entry.id, title: entry.title, at: entry.updated, task_id: entry.task_id, fresh: entry.created >= since }));
  return [...done, ...decisions, ...diagrams].sort((a, b) => b.at - a.at).slice(0, LISTED_CHANGES);
}

function runningOf(task: Task): RunningTask {
  const stage = getPipeline(task.pipeline_id)?.stages.find((s) => s.id === task.stage_id);
  const agent = getAgent(stage?.agent_id ?? task.agent_id);
  return { id: task.id, title: task.title, agent: agent?.name ?? '', step: stage?.name ?? '', activity: task.activity, since: task.run_started };
}

function epicsTouching(projectId: string): Task[] {
  const own = projectTasks(projectId);
  const parts = own.filter((task) => task.kind === 'epic').flatMap((epic) => epicTasks(epic.id));
  const holders = [...new Set(own.flatMap((task) => (task.parent_id ? [task.parent_id] : [])))].flatMap((id) => { const epic = getTask(id); return epic && epic.project_id !== projectId ? [epic] : []; });
  return [...new Map([...own, ...parts, ...holders].map((task) => [task.id, task])).values()];
}

function workState(projectId: string): StateWork {
  const tasks = epicsTouching(projectId).map((task) => ({ ...task, waiting: waitingOf(task) }));
  type Waiting = (typeof tasks)[number];
  const work = workOf(tasks, projectId);
  const names = new Map(listProjects().map((project) => [project.id, project.name]));
  const elsewhere = (task: Waiting) => (task.project_id === projectId ? {} : { project: names.get(task.project_id) ?? task.project_id });
  const waitsOf = (task: Waiting) => task.waiting?.kind ?? null;
  const brief = (task: Waiting) => ({ id: task.id, title: task.title, status: task.status, waits: waitsOf(task), ...elsewhere(task) });
  const epicShown = ({ epic, done, total, tasks: own }: EpicWork<Waiting>): StateEpic => ({ id: epic.id, title: epic.title, state: shownState(epic), done, total, ...elsewhere(epic), tasks: own.map(brief) });
  return {
    counts: { running: work.running.length, waiting: work.waiting.length, stuck: work.stuck.length, done: work.done, total: work.total },
    epics: work.epics.map(epicShown),
    elsewhere: work.elsewhere.map(epicShown),
    loose: work.loose.map(brief),
    running: work.running.map(runningOf),
    waiting: work.waiting.map((task) => ({ id: task.id, title: task.title, waits: waitsOf(task) })),
    stuck: work.stuck.map((task) => ({ id: task.id, title: task.title })),
  };
}

export function stateOf(projectId: string, parts: readonly StatePart[] = STATE_PARTS): ProjectState {
  const project = getProject(projectId);
  if (!project) throw new CommandError('not_found', m().projectMissing);
  const since = Date.now() - CHANGES_DAYS * DAY_MS;
  const entries = parts.includes('knowledge') || parts.includes('changes') ? listMemory(projectId) : [];
  return {
    project_id: projectId, project: project.name, since,
    ...(parts.includes('work') ? workState(projectId) : {}),
    ...(parts.includes('knowledge') ? { knowledge: knowledgeOf(entries) } : {}),
    ...(parts.includes('changes') ? { changes: changesOf(projectId, entries, since) } : {}),
  };
}

export const reportState = define({
  name: 'report.state',
  effect: 'read',
  description: `The state of a project now, from its tasks and knowledge: counts of tasks running, waiting for a person (to accept, answer or start) and stuck (stopped); every epic with its tasks done of total and each task's status and what it waits for, the tasks of an epic that live in another project named with that project; the epics of other projects that hold tasks of this one (elsewhere); the tasks in no epic; what each running agent is doing (agent, step, activity, since when); the plan, the knowledge areas with how many pages each holds, the latest decisions and diagrams; and what changed in the last ${CHANGES_DAYS} days: tasks done, decisions made, diagrams drawn or updated. Run by the lead it also opens the project state screen beside the chat and points at it. Use it to answer "where are we" or "what is happening in the project" and to give the person the picture instead of asking them to continue.`,
  input: z.object({ project_id: z.string(), parts: z.array(z.enum(STATE_PARTS)).min(1).optional().describe('Only these parts of the state; every part when left out.') }),
  run: ({ project_id, parts }) => stateOf(project_id, parts),
  touches: () => [{ kind: 'view', id: STATE_VIEW, act: 'opens' }],
});
