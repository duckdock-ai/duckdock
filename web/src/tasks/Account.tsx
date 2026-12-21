import { Markdown } from '@astryxdesign/core/Markdown';
import { Text } from '@astryxdesign/core/Text';
import { MARKDOWN_PARTS } from '../platform/Formula';
import { AskList, usePermissions } from '../platform/AskCard';
import { tokensCount, tokensOf } from '../platform/PulseNote';
import { reportOf, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { checkClaims } from './checkClaims';
import { markSaid } from '../../../server/src/shapes/pipeline.shared';

export function TaskAsks({ task, notify }: { task: Task; notify: (m: string) => void }) {
  const list = usePermissions(task.project_id);
  return <AskList asks={(list?.open ?? []).filter((ask) => ask.task_id === task.id)} notify={notify} />;
}
function accessAsked(task: Task) {
  const held = reportOf(task).held;
  return task.status === 'review' && held?.asks?.length ? held : null;
}
export function Account({ task, notify }: { task: Task; notify: (m: string) => void }) {
  const t = useT();
  const { work, review } = reportOf(task);
  const waits = accessAsked(task);
  if (!work && !review && !waits) return null;
  return (
    <section className="account" aria-label={t.task.account}>
      {waits && <div className="account-part"><Text type="label">{t.task.accountHeld}</Text><Markdown density="compact" components={MARKDOWN_PARTS}>{waits.text}</Markdown><TaskAsks task={task} notify={notify} /></div>}
      {work && (
        <div className="account-part account-latest">
          <Text type="label">{t.task.accountWork(work.by)}</Text>
          <Markdown components={MARKDOWN_PARTS}>{work.summary}</Markdown>
          {markSaid(work.unfinished) && <div className="account-left"><Text type="supporting" color="secondary">{t.task.accountUnfinished}</Text><Markdown density="compact" components={MARKDOWN_PARTS}>{work.unfinished}</Markdown></div>}
          {work.checks.length > 0 && <ul className="account-list">{checkClaims(work.checks, task.evidence ?? []).map((c, i) => <li key={i} className="claimed"><code>{c.command}</code><Text type="supporting" color="secondary">{t.task.claimedCheck(c.passed, c.ran)}</Text></li>)}</ul>}
        </div>
      )}
      {review && <div className="account-part"><Text type="label">{t.task.accountReview(review.by, review.verdict === 'pass', review.findings)}</Text><Markdown density="compact" components={MARKDOWN_PARTS}>{review.summary}</Markdown></div>}
      {(task.loops > 0 || tokensOf(task) > 0) && <Text type="supporting" color="secondary" hasTabularNumbers>{t.task.accountSpent(task.loops, tokensCount(t, tokensOf(task)))}</Text>}
    </section>
  );
}
