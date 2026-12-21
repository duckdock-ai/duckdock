import { z } from 'zod';
import { listEvents, taskDiagrams, taskPages } from '../db.js';
import { define } from '../platform/command.js';
import { filesWritten, type TaskOutputs } from './outputs.shared.js';
import { reach } from '../tasks/reach.js';

const MAX_TASKS = 50;

export const taskOutputs = define({
  name: 'task.outputs',
  effect: 'read',
  description: 'What tasks produced, by task id: the knowledge pages and diagrams each task wrote, and the files its agents wrote or edited, as paths in the project. The same record the context panel lists as the outputs of a conversation.',
  input: z.object({ ids: z.array(z.string()).max(MAX_TASKS) }),
  run: ({ ids }, actor): Record<string, TaskOutputs> => Object.fromEntries(ids.map((id) => {
    const task = reach(id, actor);
    const pages = [...taskPages(task.id), ...taskDiagrams(task.id)].filter((page) => page.status === 'active').map((page) => ({ id: page.id, title: page.title, kind: page.kind }));
    return [task.id, { pages, files: filesWritten(listEvents(task.id)) }];
  })),
});
