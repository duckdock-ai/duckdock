import type { ShownSource } from '../../../server/src/knowledge/pageSource.shared';
import { showChatLine } from '../platform/chatPlace';
import { useT, type Dict } from '../platform/i18n';
import { showTask } from '../platform/route';

export function sourceBy(t: Dict, source: Pick<ShownSource, 'origin' | 'author'>): string {
  const words = t.memory.source;
  if (source.origin === 'lead' || source.origin === 'review' || source.origin === 'dock') return words[source.origin];
  if (source.author === 'operator') return t.chat.you;
  return source.author || words.unknown;
}

export function sourceText(t: Dict, source: ShownSource): string {
  const words = t.memory.source;
  const chat = source.conversation;
  const place = chat ? `${source.origin === 'review' ? words.ofConversation : words.inConversation} ${chat.title || t.chat.untitled}` : source.task ? `${words.inTask} ${source.task.title}` : '';
  return [sourceBy(t, source), place].filter(Boolean).join(' ');
}

export function SourceLine({ projectId, source, notify }: { projectId: string; source: ShownSource; notify: (m: string) => void }) {
  const t = useT();
  const words = t.memory.source;
  const chat = source.conversation;
  const task = source.task;
  return (
    <span className="page-source">
      <span>{sourceBy(t, source)}</span>
      {chat && (
        <>
          <span>{source.origin === 'review' ? words.ofConversation : words.inConversation}</span>
          <button type="button" className="link" title={words.openChat} onClick={() => { showChatLine(projectId, chat.id, chat.message_id).catch((e: Error) => notify(e.message)); }}>{chat.title || t.chat.untitled}</button>
        </>
      )}
      {task && (
        <>
          <span>{words.inTask}</span>
          <button type="button" className="link" title={words.openTask} onClick={() => showTask(projectId, task.id)}>{task.title}</button>
        </>
      )}
    </span>
  );
}
