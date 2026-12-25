import { copyFileSrc, isPicturePath, pictureOfSrc } from '../../../server/src/tasks/pictures.shared';
import type { TaskOutputs } from '../../../server/src/chat/outputs.shared';
import { useMemo } from 'react';
import { outputsOf } from '../../../server/src/chat/outputs.shared';
import { isPictureName } from '../../../server/src/chat/attached.shared';
import { isEpic, type ChatLine, type Task } from '../platform/api';
import { linePictures } from './Steps';
import { withoutRepeats } from '../platform/pictureScope';
import { hasViewer, type ViewedFile } from '../platform/viewers';
import { useTaskOutputs } from './taskOutputs';

type Pictured = Pick<Task, 'id' | 'updated' | 'worktree'>;

export const madePictures = (made: TaskOutputs): ViewedFile[] => made.pictures.filter((picture) => picture.how === 'made').map(({ src, path }) => ({ src, path }));

export function viewedOf(task: Pictured, made: TaskOutputs): ViewedFile[] {
  const pictures = made.pictures.map(({ src, path }) => ({ src, path }));
  const others = made.files.filter((path) => !isPicturePath(path)).map((path) => ({ src: copyFileSrc(task.id, path, task.updated), path })).filter(hasViewer);
  return [...pictures, ...others];
}

export const madeViewed = (task: Pictured, made: TaskOutputs): ViewedFile[] => [...madePictures(made), ...viewedOf(task, made).filter((file) => !isPicturePath(file.path))];

export function scopeTasks(task: Task, all: Task[]): Task[] {
  if (!isEpic(task)) return [task];
  return [task, ...all.filter((one) => one.parent_id === task.id && !one.archived).sort((a, b) => a.created - b.created)];
}

export function usePicturesOf(tasks: Task[], notify: (m: string) => void): ViewedFile[] {
  const outputsOf = useTaskOutputs(tasks, notify);
  return withoutRepeats(tasks.flatMap((task) => viewedOf(task, outputsOf(task.id))));
}

const MARKDOWN_IMAGE = /!\[([^\]]*)\]\(([^)\s]+)\)/g;
export const saidPictures = (lines: readonly ChatLine[]): ViewedFile[] => lines.filter((line) => line.role === 'agent').flatMap((line) => [...line.text.matchAll(MARKDOWN_IMAGE)].flatMap((found) => {
  const file = pictureOfSrc(found[2] ?? '', found[1] ?? '', '');
  return file ? [file] : [];
}));

export function useConversationPictures(lines: ChatLine[], tasks: Task[], root: string, notify: (m: string) => void): ViewedFile[] {
  const made = useMemo(() => outputsOf(lines), [lines]);
  const own = useMemo(() => tasks.filter((task) => made.tasks.includes(task.id)), [tasks, made]);
  const ofTasks = usePicturesOf(own, notify);
  const attached = made.images.filter(isPictureName).map((name) => ({ src: `/api/chat-images/${name}`, path: name }));
  return withoutRepeats([...attached, ...linePictures(lines, root), ...saidPictures(lines), ...ofTasks]);
}
