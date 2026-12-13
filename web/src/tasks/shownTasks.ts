import { pointMark } from '../platform/AgentPointer';
const TASK_ATTR = 'data-task';
export const taskMark = (id: string) => ({ [TASK_ATTR]: id, ...pointMark('task', id) });
export function neighbour(id: string, step: 1 | -1): string | null {
  const ids = [...new Set([...document.querySelectorAll(`[${TASK_ATTR}]`)].map((el) => el.getAttribute(TASK_ATTR) ?? ''))];
  const at = ids.indexOf(id);
  return at < 0 ? null : ids[at + step] ?? null;
}
