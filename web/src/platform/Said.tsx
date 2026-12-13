import { ChatMessage, ChatMessageBubble } from '@astryxdesign/core/Chat';
import { Markdown } from '@astryxdesign/core/Markdown';
import { MARKDOWN_PARTS } from './Formula';
import type { TaskEvent } from './api';

export function Said({ event, time }: { event: TaskEvent; time: string }) {
  const mine = event.kind === 'user' || event.kind === 'review';
  return (
    <ChatMessage sender={mine ? 'user' : 'assistant'} name={`${event.actor} · ${time}`}>
      <ChatMessageBubble>{mine ? event.text : <Markdown density="compact" components={MARKDOWN_PARTS}>{event.text}</Markdown>}</ChatMessageBubble>
    </ChatMessage>
  );
}
