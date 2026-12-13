import { run } from '../platform/command.js';
import { addEvent, getPipeline, getTask, listPipelines, listTasks } from '../db.js';
import { m } from '../platform/i18n.js';
import { when } from '../platform/lifecycle.js';
import { taskCreate } from './taskCommands.js';

when('taskFailed', ({ taskId, reason }) => {
  const task = getTask(taskId);
  const flow = task && getPipeline(task.pipeline_id);
  const target = flow?.failure_flow_id ? getPipeline(flow.failure_flow_id) : undefined;
  if (!task || !target) return;
  if (listPipelines().some((p) => p.failure_flow_id === task.pipeline_id)) return;
  const mark = m().failureTaskMark(task.id);
  if (listTasks().some((t) => t.project_id === task.project_id && t.pipeline_id === target.id && t.status !== 'done' && t.description.includes(mark))) return;
  const made = run(taskCreate, { project_id: task.project_id, title: m().failureTaskTitle(task.title), description: m().failureTaskText(task.title, reason, mark), pipeline: target.id, start: true }, { kind: 'operator' });
  addEvent(task.id, 'system', 'dock', m().failureTaskMade(target.name, made.title));
});
