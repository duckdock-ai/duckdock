import { Button } from '@astryxdesign/core/Button';
import { ChatSystemMessage } from '@astryxdesign/core/Chat';
import { api, type ChatLine, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { showTask } from '../platform/route';

interface Planned { task_id: string; title: string; plan: string }
function plannedOf(text: string): Planned | null {
  try {
    const x: unknown = JSON.parse(text);
    if (!x || typeof x !== 'object' || !('task_id' in x) || !('title' in x) || !('plan' in x)) return null;
    return typeof x.task_id === 'string' && typeof x.title === 'string' && typeof x.plan === 'string' ? { task_id: x.task_id, title: x.title, plan: x.plan } : null;
  } catch { return null; }
}

export function FollowUpLine({ line, tasks, notify }: { line: ChatLine; tasks: Task[]; notify: (m: string) => void }) {
  const t = useT();
  const planned = plannedOf(line.text);
  if (!planned) return null;
  const task = tasks.find((one) => one.id === planned.task_id);
  const pending = !!task?.follow_up && task.status !== 'done';
  const cancel = () => { api(`/commands/task.cancel_follow_up`, 'POST', { id: planned.task_id }).catch((e: Error) => notify(e.message)); };
  return (
    <ChatSystemMessage>
      <span className="waiting-line">
        {pending ? t.chat.followUpPending : t.chat.followUpOff}
        <button type="button" className="link" onClick={() => showTask(line.project_id, planned.task_id)}>{planned.title}</button>
        <span>{planned.plan}</span>
        {pending && <Button size="sm" variant="ghost" label={t.chat.followUpCancel} onClick={cancel} />}
      </span>
    </ChatSystemMessage>
  );
}
