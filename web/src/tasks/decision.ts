const MERGE = 'merge';
const SNAPSHOT = 'snapshot';
const BRANCH_SHOWN = 28;
const BRANCH_HEAD = 18;

interface Ahead { name: string; kind: string }
interface Decided { ahead?: Ahead[] | undefined; branch: string | null; kept_branch?: string | undefined }
interface Outlook { files: number; conflicts: string[]; into: string }
export interface DecisionWords {
  applyChanges: string; applyShort: string; decisionNothing: string; decisionKept: string; decisionSnapshot: string;
  decisionMerges: (label: string, into: string) => string; decisionThen: (steps: string) => string;
}

interface Copied { id: string; project_id: string; worktree?: string | null | undefined }
export const copySourceOf = (task: Copied): { projectId: string; copy: string } | null => (task.worktree ? { projectId: task.project_id, copy: task.id } : null);

export const mergesNext = (task: Pick<Decided, 'ahead'>): boolean => (task.ahead ?? []).some((s) => s.kind === MERGE);
export const appliesChanges = (task: Decided, merge: Pick<Outlook, 'files'> & { uncommitted?: boolean | undefined } | null): boolean => mergesNext(task) && !!task.branch && (merge === null || merge.files > 0 || merge.uncommitted === true);

export const middleCut = (text: string, room = BRANCH_SHOWN, head = BRANCH_HEAD): string => (text.length <= room ? text : `${text.slice(0, head)}…${text.slice(text.length - (room - head - 1))}`);

export function branchShown(branch: string, taskId: string): string {
  const mark = `/${taskId}/`;
  const at = branch.indexOf(mark);
  return at < 0 ? branch : branch.slice(at + mark.length);
}

export function decisionOutcome(words: DecisionWords, task: Decided, merge: Outlook | null, label: string): string {
  const ahead = task.ahead ?? [];
  if (mergesNext(task)) return merge && !merge.files && !merge.conflicts.length ? words.decisionNothing : words.decisionMerges(label === words.applyChanges ? words.applyShort : label, merge?.into ?? '');
  if (ahead.length) return words.decisionThen(ahead.map((s) => s.name).join(' → '));
  if (!task.branch) return words.decisionNothing;
  return task.kept_branch === SNAPSHOT ? words.decisionSnapshot : words.decisionKept;
}

export const outlookInDetails = (merge: { behind: number; conflicts: string[] }): boolean => merge.behind > 0 && !merge.conflicts.length;

const OPEN_WORK = ['unfinished', 'unreported'] as const;
export type OpenWait = (typeof OPEN_WORK)[number];
export const openWaitOf = (task: { waiting?: { kind: string } | null | undefined }): OpenWait | null => OPEN_WORK.find((kind) => kind === task.waiting?.kind) ?? null;
export const isHeld = (gate: { held: boolean } | undefined): boolean => gate?.held === true;
export const reasonOf = (gate: { held: boolean } | undefined, reason: string): { override: string } | { why: string } => (isHeld(gate) ? { override: reason } : { why: reason });
