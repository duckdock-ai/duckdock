import { z } from 'zod';
import { raise, settle } from '../people/attention.js';
import { addProblem, getProject, getTask, hasOpenSubject, newId, openProblemsOf, openSystemProblems, resolveProblems, tasksHeldBy, type Problem } from '../db.js';
import { resolveSystemProblem } from '../flows/systemProblems.js';
import { when } from '../platform/lifecycle.js';
import type { ProblemGroup, ProblemLine, ProblemPlace } from '../shapes/problems.shared.js';
import { actorName, agentActor, CommandError, define, isPerson, run, type Actor } from '../platform/command.js';
import { addRunTools } from '../flows/runtools.js';
import type { DockTool } from '../knowledge/memory.js';
import { m } from '../platform/i18n.js';

const WHAT_CHARS = 600;
const SEEN_CHARS = 600;
const ENVIRONMENT_GROUP = 'environment';
const TASK_GROUP = 'task:';


const groupKeyOf = (problem: Pick<Problem, 'place' | 'task_id'>): string => (problem.place === 'task' && problem.task_id ? `${TASK_GROUP}${problem.task_id}` : ENVIRONMENT_GROUP);
const subjectOf = (projectId: string, key: string): string => `problem:${projectId}:${key}`;
const sameWhat = (text: string): string => text.toLowerCase().replace(/\s+/g, ' ').trim();
const added = <T>(list: T[], value: T | null): T[] => (value === null || list.includes(value) ? list : [...list, value]);

function lineOf(lines: Map<string, ProblemLine>, problem: Problem): void {
  const key = sameWhat(problem.what);
  const line = lines.get(key);
  if (!line) {
    lines.set(key, { what: problem.what, seen: problem.seen, agents: problem.agent ? [problem.agent] : [], tasks: problem.task_id ? [problem.task_id] : [], times: 1, first: problem.created, last: problem.created, ids: [problem.id] });
    return;
  }
  lines.set(key, { ...line, seen: line.seen || problem.seen, agents: added(line.agents, problem.agent || null), tasks: added(line.tasks, problem.task_id), times: line.times + 1, first: Math.min(line.first, problem.created), last: Math.max(line.last, problem.created), ids: [...line.ids, problem.id] });
}

function titleOf(key: string, taskId: string | null): string {
  if (key === ENVIRONMENT_GROUP || !taskId) return m().problemEnvironmentTitle;
  return getTask(taskId)?.title ?? taskId;
}

const SYSTEM_GROUP = 'system:';
const REPORTED_PLACES = ['task', 'environment'] as const satisfies readonly ProblemPlace[];
function systemGroups(projectId: string): ProblemGroup[] {
  return openSystemProblems().flatMap((problem) => {
    const held = tasksHeldBy(problem.id);
    if (problem.project_id !== projectId && !held.some((id) => getTask(id)?.project_id === projectId)) return [];
    const line: ProblemLine = { what: problem.what, seen: '', agents: [], tasks: held, times: held.length, first: problem.created, last: problem.created, ids: [problem.id] };
    return [{ key: `${SYSTEM_GROUP}${problem.id}`, place: 'system' as const, task_id: null, title: m().systemProblemTitle(held.length), lines: [line], last: problem.created }];
  });
}

export function problemGroups(projectId: string): ProblemGroup[] {
  return [...systemGroups(projectId), ...reportedGroups(projectId)];
}

function reportedGroups(projectId: string): ProblemGroup[] {
  const grouped = new Map<string, { place: ProblemPlace; task_id: string | null; lines: Map<string, ProblemLine> }>();
  for (const problem of openProblemsOf(projectId).filter((one) => one.place !== 'system')) {
    const key = groupKeyOf(problem);
    const group = grouped.get(key) ?? { place: problem.place === 'task' && problem.task_id ? 'task' : 'environment', task_id: problem.place === 'task' ? problem.task_id : null, lines: new Map() };
    lineOf(group.lines, problem);
    grouped.set(key, group);
  }
  return [...grouped.entries()].map(([key, group]) => {
    const lines = [...group.lines.values()].sort((a, b) => b.last - a.last);
    return { key, place: group.place, task_id: group.task_id, title: titleOf(key, group.task_id), lines, last: lines[0]?.last ?? 0 };
  }).sort((a, b) => b.last - a.last);
}

function announceGroup(projectId: string, key: string, title: string, what: string): void {
  const subject = subjectOf(projectId, key);
  if (hasOpenSubject(subject)) return;
  raise({ project_id: projectId, subject, kind: 'problem', title: m().problemNoticeTitle(title), text: what, people: [] });
}

const fromAgent = (actor: Actor): Extract<Actor, { kind: 'agent' }> => {
  if (actor.kind !== 'agent') throw new CommandError('forbidden', m().problemOnlyAgents);
  return actor;
};

export const problemReport = define({
  name: 'problem.report',
  effect: 'write',
  description: 'Record a problem an agent ran into with its task or with the environment it works in, for a person to see in For me. It never stops the work.',
  input: z.object({
    place: z.enum(REPORTED_PLACES).default('task'),
    what: z.string().trim().max(WHAT_CHARS).default(''),
    seen: z.string().trim().max(SEEN_CHARS).default(''),
  }),
  run: (input, actor) => {
    const agent = fromAgent(actor);
    const what = input.what || input.seen;
    if (!what) return { recorded: false };
    const place: ProblemPlace = input.place === 'task' && agent.taskId ? 'task' : 'environment';
    const problem = addProblem({ id: newId(), project_id: agent.projectId, task_id: agent.taskId, place, what, seen: input.what ? input.seen : '', agent: agent.name, run_id: null, fingerprint: null, connection_id: null });
    const key = groupKeyOf(problem);
    announceGroup(agent.projectId, key, titleOf(key, problem.task_id), what);
    return { recorded: true };
  },
});

export const problemList = define({
  name: 'problem.list',
  effect: 'read',
  description: 'Open problems of a project, grouped: one group per system problem (group key system:<id>: one cause holds several tasks, which wait without spending tries), one group per task for problems an agent reported with a task, one group for the environment. Repeated reports of the same problem are counted in one line.',
  input: z.object({ project_id: z.string() }),
  run: (input) => problemGroups(input.project_id),
});

export const problemResolve = define({
  name: 'problem.resolve',
  effect: 'write',
  description: 'Mark the reported problems of one group as dealt with: the group key is task:<task id> or environment. Only a person.',
  input: z.object({ project_id: z.string(), group: z.string().trim().min(1) }),
  run: (input, actor) => {
    if (!isPerson(actor)) throw new CommandError('forbidden', m().problemResolveIsPersons);
    if (!getProject(input.project_id)) throw new CommandError('not_found', m().projectMissing);
    if (input.group.startsWith(SYSTEM_GROUP)) return { resolved: resolveSystemProblem(input.group.slice(SYSTEM_GROUP.length), actorName(actor)) };
    const group = problemGroups(input.project_id).find((one) => one.key === input.group);
    if (!group) throw new CommandError('not_found', m().problemGroupMissing);
    const resolved = resolveProblems(group.lines.flatMap((line) => line.ids), actorName(actor));
    settle(subjectOf(input.project_id, group.key));
    return { resolved };
  },
});

when('systemProblem', (event) => {
  if (event.opened) raise({ project_id: event.projectId, subject: subjectOf(event.projectId, `${SYSTEM_GROUP}${event.problemId}`), kind: 'problem', title: m().problemNoticeTitle(m().systemProblemTitle(event.tasks)), text: event.what, people: [] });
});
when('systemProblemLifted', (event) => settle(subjectOf(event.projectId, `${SYSTEM_GROUP}${event.problemId}`)));

export const PROBLEM_RECORDED = 'Recorded for a person. Nobody answers during this run; go on with the work.';
const fromTool = (value: unknown): string => (typeof value === 'string' ? value : '');
const placeOf = (value: unknown): ProblemPlace => REPORTED_PLACES.find((place) => place === value) ?? 'task';

export const reportProblemTool: DockTool = {
  name: 'report_problem',
  description: 'Tell a person that the task or the environment looks broken, without stopping: a file or service the task names is missing, a key or connection does not work, a tool fails without an error, the task contradicts itself or the project knowledge. The report goes to the person\'s For me, grouped with other reports on the same task or environment; nobody answers during this run, so go on with what you can still do. Never put a secret value or file contents in it.',
  inputSchema: {
    type: 'object',
    properties: {
      what: { type: 'string', description: 'What is broken, in one or two sentences' },
      seen: { type: 'string', description: 'How you saw it: the command, tool or file and what it answered, in one or two lines' },
      place: { type: 'string', enum: [...REPORTED_PLACES], description: 'task: the problem is with this task (its description, its files, its criteria); environment: with where the work runs (keys, services, tools, the machine)' },
    },
    required: ['what'],
  },
  run: (args, ctx) => {
    try { run(problemReport, { place: placeOf(args.place), what: fromTool(args.what), seen: fromTool(args.seen) }, agentActor(ctx)); }
    catch (e) { console.error(`duckdock: a reported problem was not kept: ${e instanceof Error ? e.message : String(e)}`); }
    return PROBLEM_RECORDED;
  },
};
addRunTools(reportProblemTool);
