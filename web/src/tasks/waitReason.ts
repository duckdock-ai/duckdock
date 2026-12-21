import { queueWaitOf } from '../../../server/src/shapes/queueWait.shared';
import type { Task } from '../platform/api';
import { useT } from '../platform/i18n';

const TITLE_SHOWN = 48;
const cut = (title: string) => (title.length > TITLE_SHOWN ? `${title.slice(0, TITLE_SHOWN).trimEnd()}…` : title);

export function useWaitReason(task: Pick<Task, 'waits_on' | 'status'>): string | null {
  const t = useT();
  const wait = queueWaitOf(task);
  if (!wait) return null;
  const words = t.dispatch.waitsOn;
  if (wait.kind === 'overlap' || wait.kind === 'needs') return words[wait.kind](cut(wait.title ?? ''));
  return words[wait.kind];
}
