import { ChatMessage, ChatMessageBubble } from '@astryxdesign/core/Chat';
import { Markdown } from '@astryxdesign/core/Markdown';
import { MARKDOWN_PARTS } from './Formula';
import { MOVER, type TaskEvent } from './api';
import { useT, type Dict } from './i18n';

export function moverName(t: Dict, by: string, behalf = ''): string {
  if (by === MOVER.dock) return t.moves.dock;
  if (by === MOVER.lead) return behalf ? t.moves.leadFor(behalf) : t.moves.lead;
  if (by === MOVER.person) return t.moves.you;
  return by;
}

export function Said({ event, time }: { event: TaskEvent; time: string }) {
  const t = useT();
  const mine = event.kind === 'user' || event.kind === 'review';
  return (
    <ChatMessage sender={mine ? 'user' : 'assistant'} name={`${moverName(t, event.actor)} · ${time}`}>
      <ChatMessageBubble>{mine ? event.text : <Markdown density="compact" components={MARKDOWN_PARTS}>{event.text}</Markdown>}</ChatMessageBubble>
    </ChatMessage>
  );
}
