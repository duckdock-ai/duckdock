import { z } from 'zod';
import { addEvent, flowStore, getPipeline, listTasks, setTask, type Task } from '../db.js';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { flowOf } from './flow.js';
import { stageAt } from './route.js';

interface Stayed { id: string; title: string; why: 'running' | 'gone' }
const MOVED = 'moved';
const ALREADY = 'already';
function moveOne(task: Task, versionId: string, n: number): Stayed | typeof MOVED | typeof ALREADY {
  const run = task.run_id ? flowStore.run(task.run_id) : undefined;
  if (!run || run.ended || run.version_id === versionId) return ALREADY;
  if (task.status === 'running') return { id: task.id, title: task.title, why: 'running' };
  const was = stageAt(flowOf(task) ?? { stages: [] }, task.stage_id);
  const next = flowOf({ pipeline_id: task.pipeline_id, run_id: null })?.stages.find((stage) => stage.name === was?.name);
  if (was && !next) return { id: task.id, title: task.title, why: 'gone' };
  flowStore.moveRun(run.id, versionId);
  if (next) setTask(task.id, { stage_id: next.id }, false);
  addEvent(task.id, 'system', 'dock', m().movedToVersion(n));
  return MOVED;
}

export const pipelineMoveTasks = define({
  name: 'pipeline.move_tasks',
  effect: 'write',
  description: "Move the tasks on their way through a pipeline onto its published version: a task standing on a step the new version also has (by name) continues there on the new version; a running task, or one on a step the new version dropped, stays on its own version. Answers who moved and who stayed and why.",
  input: z.object({ id: z.string() }),
  run: ({ id }) => {
    const pipeline = getPipeline(id);
    const version = pipeline?.published_id ? flowStore.version(pipeline.published_id) : undefined;
    if (!pipeline || !version) throw new CommandError('invalid', m().noSuchPipeline);
    const onTheWay = listTasks().filter((task) => task.pipeline_id === id && task.status !== 'done' && !!task.run_id);
    const ends = onTheWay.map((task) => moveOne(task, version.id, version.n));
    return { version: version.n, moved: ends.filter((end) => end === MOVED).length, stayed: ends.filter((end): end is Stayed => typeof end === 'object') };
  },
});
