import { Badge } from '@astryxdesign/core/Badge';
import { Text } from '@astryxdesign/core/Text';
import type { Task } from '../platform/api';
import { MergeNote, type MergeState } from './MergeNote';
import { useT } from '../platform/i18n';
import { mergesNext } from './decision';


export function useAcceptLabel(task: Task, sending: boolean): string {
  const t = useT();
  if (sending) return t.task.sending;
  if (task.accept_label) return task.accept_label;
  if (mergesNext(task)) return t.task.applyChanges;
  return task.branch ? t.task.accept : t.task.acceptResult;
}

function AfterAccept({ task }: { task: Task }) {
  const t = useT();
  const ahead = task.ahead ?? [];
  const words = ahead.length ? t.task.thenSteps(ahead.map((s) => s.name).join(' → ')) : task.branch ? (task.pipeline_id ? t.task.thenKept(task.branch) : t.task.thenKeptPlain(task.branch)) : '';
  return words ? <Text type="supporting" color="secondary">{words}</Text> : null;
}

const PULL_NUMBER = /\/(\d+)\/?$/;
export function PullLink({ pull }: { pull: NonNullable<Task['pull']> }) {
  const t = useT();
  const number = PULL_NUMBER.exec(pull.url)?.[1];
  return (
    <span className="pull-link">
      <a href={pull.url} target="_blank" rel="noreferrer">{number ? t.task.pullNumbered(number) : t.task.propPull}</a>
      {pull.checks && <Badge variant={pull.checks === 'passed' ? 'success' : 'error'} label={t.task.pullChecks[pull.checks]} />}
    </span>
  );
}

export function AcceptNotes({ task, merge }: { task: Task; merge: MergeState | null }) {
  return (
    <>
      {task.pull && <PullLink pull={task.pull} />}
      <AfterAccept task={task} />
      {mergesNext(task) && <MergeNote state={merge} />}
    </>
  );
}
