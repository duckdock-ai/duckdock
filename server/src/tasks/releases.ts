import { z } from 'zod';
import { CommandError, define } from '../platform/command.js';
import { addEvent, createTask, getPipeline, getProject, getTask, listTasks, releaseTasks, setTask, taskReport, updateProject, type Project, type Status, type Task } from '../db.js';
import { accept, awaitsDecision } from '../flows/dispatcher.js';
import { flowOf } from '../flows/flow.js';
import { m } from '../platform/i18n.js';
import { when, queueChanged } from '../platform/lifecycle.js';
import { readJson } from '../platform/stored.js';
import { projectStatuses, statusOf } from '../fields/statuses.js';
import { authorFor } from './taskCommands.js';

const DAY_CHARS = 10;
const MAX_RELEASE_TASKS = 200;
const SUMMARY_CHARS = 600;
const WAITS: Status[] = ['review', 'done'];
const DOCK = 'dock';

const releaseRule = z.object({ from: z.string(), pipeline_id: z.string(), to: z.string() });
export type ReleaseRule = z.infer<typeof releaseRule>;
const NO_RULE: ReleaseRule = { from: '', pipeline_id: '', to: '' };

export const releaseRuleOf = (project: Pick<Project, 'release'>): ReleaseRule => readJson(project.release, releaseRule, NO_RULE);

const shownStatus = (task: Task, project: Project) => statusOf(task, project, task.pipeline_id ? flowOf(task) ?? null : null).id;
const holds = (task: Task) => releaseTasks(task.id).length > 0;
const free = (task: Task) => task.kind === 'task' && !task.archived && !task.release_id && WAITS.includes(task.status) && !holds(task);

function gathered(project: Project, rule: ReleaseRule, ids: string[] | undefined): Task[] {
  if (!ids) return listTasks().filter((task) => task.project_id === project.id && free(task) && shownStatus(task, project) === rule.from);
  return [...new Set(ids)].map((id) => {
    const task = getTask(id);
    if (!task || task.project_id !== project.id) throw new CommandError('not_found', m().taskNotFound);
    if (!free(task)) throw new CommandError('invalid', m().releaseCannotHold(task.title));
    return task;
  });
}

const lineOf = (task: Task) => {
  const summary = taskReport(task).work?.summary.trim().slice(0, SUMMARY_CHARS) ?? '';
  return summary ? `- ${task.title} (${task.id})\n  ${summary.replaceAll('\n', '\n  ')}` : `- ${task.title} (${task.id})`;
};

export const projectRelease = define({
  name: 'project.release',
  effect: 'write',
  description: 'Set how a project releases: from — the status whose tasks a release gathers (a status of a task that waits for a person or is done); pipeline_id — the pipeline the release itself goes through; to — the status of finished tasks that were released. An empty pipeline_id turns releases off.',
  input: z.object({ project_id: z.string(), from: z.string().default(''), pipeline_id: z.string().default(''), to: z.string().default('') }),
  run: ({ project_id, ...rule }): ReleaseRule => {
    const project = getProject(project_id);
    if (!project) throw new CommandError('not_found', m().projectMissing);
    if (!rule.pipeline_id) { updateProject(project.id, { release: '' }); return NO_RULE; }
    const statuses = projectStatuses(project);
    const from = statuses.find((s) => s.id === rule.from);
    const to = statuses.find((s) => s.id === rule.to);
    if (!getPipeline(rule.pipeline_id)) throw new CommandError('not_found', m().pipelineMissing);
    if (!from || !WAITS.includes(from.state)) throw new CommandError('invalid', m().releaseFromWrong);
    if (!to || to.state !== 'done' || to.id === from.id) throw new CommandError('invalid', m().releaseToWrong);
    updateProject(project.id, { release: JSON.stringify(rule) });
    return rule;
  },
  touches: () => [{ kind: 'setting', id: 'release', act: 'changes' }],
});

export const releaseCreate = define({
  name: 'release.create',
  lead: 'ask',
  effect: 'write',
  description: 'Make a release: one task that holds the tasks waiting in the project\'s release status (or the tasks named in task_ids) and goes through the project\'s release pipeline. Its description lists the held tasks with what was done in each. When the release finishes, held tasks that waited for a person are accepted and all of them take the released status. Set the rule first with project.release.',
  input: z.object({ project_id: z.string(), task_ids: z.array(z.string()).min(1).max(MAX_RELEASE_TASKS).optional(), title: z.string().trim().optional() }),
  run: (input, actor): Task => {
    if (actor.kind === 'agent') throw new CommandError('forbidden', m().agentsDoNotChangeTasks);
    const project = getProject(input.project_id);
    if (!project) throw new CommandError('not_found', m().projectMissing);
    const rule = releaseRuleOf(project);
    if (!rule.pipeline_id || !getPipeline(rule.pipeline_id)) throw new CommandError('invalid', m().releaseNotSet);
    const tasks = gathered(project, rule, input.task_ids);
    if (!tasks.length) throw new CommandError('invalid', m().releaseEmpty);
    const release = createTask({
      project_id: project.id, pipeline_id: rule.pipeline_id, author: authorFor(actor) ?? '',
      title: input.title || m().releaseTitle(new Date().toISOString().slice(0, DAY_CHARS)),
      description: `${m().releaseHolds(tasks.length)}\n\n${tasks.map(lineOf).join('\n')}`,
    });
    for (const task of tasks) setTask(task.id, { release_id: release.id }, false);
    addEvent(release.id, 'system', DOCK, m().releaseGathered(tasks.length));
    setTask(release.id, { status: 'ready' });
    queueChanged();
    return getTask(release.id) ?? release;
  },
  touches: (_, made) => [{ kind: 'task', id: made.id, act: 'creates' }],
});

function released(releaseId: string) {
  const release = getTask(releaseId);
  const project = release && getProject(release.project_id);
  const held = releaseTasks(releaseId);
  if (!release || !project || !held.length) return;
  const { to } = releaseRuleOf(project);
  for (const task of held) {
    setTask(task.id, { named_status: to }, false);
    if (!awaitsDecision(task)) continue;
    addEvent(task.id, 'review', DOCK, m().acceptedByRelease(release.title));
    accept(task);
  }
  queueChanged();
}

export function watchReleases() {
  when('runOver', ({ taskId, how }) => { if (how === 'done') released(taskId); });
}
