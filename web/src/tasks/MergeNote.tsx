import { useEffect, useState } from 'react';
import { api, type Status, type Task } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';

const CLASH_FILES_SHOWN = 4;

export interface MergeState { behind: number; ahead: number; files: number; conflicts: string[]; into: string; method: string; sync: boolean; branch: string; uncommitted?: boolean }
export function useTaskFact<Fact>(task: Task, during: Status, fact: string, again?: unknown): Fact | null {
  const [state, setState] = useState<Fact | null>(null);
  const [status, setStatus] = useState(task.status);
  if (status !== task.status) { setStatus(task.status); setState(null); }
  useEffect(() => {
    if (task.status !== during) return;
    let alive = true;
    api<Fact>(`/tasks/${task.id}/${fact}`).then((s) => { if (alive) setState(s); }).catch(() => {});
    return () => { alive = false; };
  }, [task.id, task.status, task.updated, during, fact, again]);
  return state;
}
export const useMergeState = (task: Task): MergeState | null => useTaskFact<MergeState>(task, 'review', 'mergeable');

export function outlookLine(t: Dict, state: MergeState): string {
  if (!state.files && !state.conflicts.length) return t.task.mergeNothing(state.into);
  if (state.conflicts.length) return t.task.mergeClash(state.into, state.conflicts.slice(0, CLASH_FILES_SHOWN).join(', '), Math.max(0, state.conflicts.length - CLASH_FILES_SHOWN));
  if (state.behind) return state.sync ? t.task.mergeBehind(state.into, state.behind) : t.task.mergeBehindAsIs(state.into, state.behind);
  return t.task.mergeClean(state.into);
}

export function MergeNote({ state }: { state: MergeState | null }) {
  const t = useT();
  if (!state) return null;
  return (
    <div className={`merge-note${state.conflicts.length ? ' clash' : ''}`}>
      <span className="merge-route"><code>{state.branch}</code><span aria-hidden="true">→</span><code>{state.into}</code><span>{t.steps.choices.merge_method?.[state.method] ?? state.method}</span><span>{t.task.mergeSize(state.ahead, state.files)}</span></span>
      <p>{outlookLine(t, state)}</p>
    </div>
  );
}
