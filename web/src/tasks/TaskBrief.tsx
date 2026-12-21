import { pointMark } from '../platform/AgentPointer';
import { contextMark } from '../../../server/src/chat/contextItems.shared';
import { Markdown } from '@astryxdesign/core/Markdown';
import { Text } from '@astryxdesign/core/Text';
import { BRIEF_EVENT, briefOf } from '../../../server/src/flows/stepBrief.shared';
import type { TaskEvent } from '../platform/api';
import { MARKDOWN_PARTS } from '../platform/Formula';
import { useT } from '../platform/i18n';
import { PicturesLarge } from './TaskPictures';

export const firstBrief = (events: TaskEvent[]) => events.find((e) => e.kind === BRIEF_EVENT);

export function TaskBrief({ event, open, marked = false }: { event: TaskEvent; open: boolean; marked?: boolean }) {
  const t = useT();
  const brief = briefOf(event.detail);
  const title = brief?.step ? t.task.briefOfStep(event.actor, brief.step) : t.task.briefOf(event.actor);
  const time = new Date(event.ts).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <details className="task-brief" open={open} {...(marked ? pointMark('field', contextMark('brief')) : {})}>
      <summary><Text weight="semibold">{title}</Text><Text type="supporting" color="secondary">{time}</Text></summary>
      <PicturesLarge markdown={event.text}><div className="task-doc"><Markdown density="compact" components={MARKDOWN_PARTS}>{event.text}</Markdown></div></PicturesLarge>
      {brief?.context && <details className="task-brief-context"><summary>{t.task.briefContext}</summary><pre>{brief.context}</pre></details>}
    </details>
  );
}

export function FirstBrief({ events, open }: { events: TaskEvent[]; open: boolean }) {
  const first = firstBrief(events);
  return first ? <TaskBrief event={first} open={open} marked /> : null;
}
