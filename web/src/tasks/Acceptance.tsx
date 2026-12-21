import { Text } from '@astryxdesign/core/Text';
import type { Task } from '../platform/api';
import { MergeNote, type MergeState } from './MergeNote';
import { useT } from '../platform/i18n';
import { appliesChanges, mergesNext } from './decision';
import { PullRow } from '../platform/PullRow';


export function useAcceptLabel(task: Task, sending: boolean, merge: MergeState | null): string {
  const t = useT();
  if (sending) return t.task.sending;
  if (task.accept_label) return task.accept_label;
  if (appliesChanges(task, merge)) return merge?.into ? t.task.applyTo(merge.into) : t.task.applyChanges;
  return task.branch ? t.task.accept : t.task.acceptResult;
}

function AfterAccept({ task }: { task: Task }) {
  const t = useT();
  const ahead = task.ahead ?? [];
  const words = ahead.length ? t.task.thenSteps(ahead.map((s) => s.name).join(' → ')) : task.branch ? (task.pipeline_id ? t.task.thenKept(task.branch) : t.task.thenKeptPlain(task.branch)) : '';
  return words ? <Text type="supporting" color="secondary">{words}</Text> : null;
}

export function AcceptNotes({ task, merge }: { task: Task; merge: MergeState | null }) {
  return (
    <>
      {(task.pulls ?? []).map((pull) => <PullRow key={pull.id} pull={pull} />)}
      <AfterAccept task={task} />
      {mergesNext(task) && <MergeNote state={merge} />}
    </>
  );
}
