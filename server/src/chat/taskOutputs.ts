import { z } from 'zod';
import { getProject, listEvents, taskDiagrams, taskPages, type Task } from '../db.js';
import { define } from '../platform/command.js';
import { taskChanges } from '../platform/git.js';
import { deliveredOf } from '../platform/merge.shared.js';
import { readJson } from '../platform/stored.js';
import type { TaskOutputs } from './outputs.shared.js';
import { reach } from '../tasks/reach.js';
import { copyFileTime } from '../tasks/copyFiles.js';
import { listArtifacts } from '../flows/browser.js';
import { artifactSrc, copyFileSrc, isPicturePath, type OutputPicture } from '../tasks/pictures.shared.js';

const MAX_TASKS = 50;
const TOOL_EVENT = 'tool';
const SHOWN_CALL = z.object({ tool: z.string().optional(), input: z.unknown().optional(), images: z.array(z.string()).optional() });
const PATH_FIELD = z.object({ file_path: z.string() });

async function changedFiles(task: Task): Promise<string[]> {
  const delivered = deliveredOf(task.delivered);
  if (delivered) return delivered.files.map((file) => file.path);
  const project = getProject(task.project_id);
  return project ? ((await taskChanges(project, task)) ?? []).map((change) => change.path) : [];
}

function picturesRead(task: Task): OutputPicture[] {
  return listEvents(task.id).filter((event) => event.kind === TOOL_EVENT).flatMap((event) => {
    const call = readJson(event.detail, SHOWN_CALL, {});
    const named = PATH_FIELD.safeParse(call.input);
    const path = named.success ? named.data.file_path : call.tool ?? event.text;
    return (call.images ?? []).map((src): OutputPicture => ({ path, src, how: 'read', at: event.ts }));
  });
}

function picturesMade(task: Task, files: string[]): OutputPicture[] {
  return files.filter(isPicturePath).flatMap((path): OutputPicture[] => {
    const at = copyFileTime(task, path);
    return at === null ? [] : [{ path, src: copyFileSrc(task.id, path, at), how: 'made', at }];
  });
}

const picturesKept = (task: Task): OutputPicture[] => listArtifacts(task.id).map(({ name, ts }) => ({ path: name, src: artifactSrc(task.id, name), how: 'made', at: ts }));

async function outputsOf(task: Task): Promise<TaskOutputs> {
  const pages = [...taskPages(task.id), ...taskDiagrams(task.id)].filter((page) => page.status === 'active').map((page) => ({ id: page.id, title: page.title, kind: page.kind }));
  const files = await changedFiles(task);
  const pictures = [...picturesRead(task), ...picturesMade(task, files), ...picturesKept(task)].sort((a, b) => a.at - b.at);
  return { pages, files, pictures };
}

export const taskOutputs = define({
  name: 'task.outputs',
  effect: 'read',
  description: 'What tasks produced, by task id: the knowledge pages and diagrams each task wrote, the files that really changed, as paths in the project: from git, the changes of the working copy, or what was merged once the work is delivered, and the pictures: picture files the task made (changed files, and pictures kept from its working copy such as screenshots) and pictures its agents looked at, oldest first, each with how (made or read) and src, the address DuckDock shows it from. A file an agent tried to write without changing it is not listed. To show a picture to the person, put it in your answer as a Markdown image with that src: ![name](src).',
  input: z.object({ ids: z.array(z.string()).max(MAX_TASKS) }),
  run: async ({ ids }, actor): Promise<Record<string, TaskOutputs>> => {
    const tasks = ids.map((id) => reach(id, actor));
    return Object.fromEntries(await Promise.all(tasks.map(async (task): Promise<[string, TaskOutputs]> => [task.id, await outputsOf(task)])));
  },
});
