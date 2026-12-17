import { ChatMessage, ChatMessageBubble, ChatSystemMessage } from '@astryxdesign/core/Chat';
import type { DraftPart } from '../../../server/src/chat/turnParts.shared';
import type { ChatLine } from '../platform/api';
import { useT } from '../platform/i18n';
import { AnswerParts, LivePart } from './Answer';
import { SaidText } from './composing';
import { DecisionCard } from './DecisionCard';
import { feedOf, type FeedItem } from './Feed';
import { FailureLine } from './MainChat';

export interface ThreadItem { ts: number; key: string; item: FeedItem }
const SHOWN_ROLES = new Set<string>(['user', 'system', 'decision', 'failure']);

export function threadItems(lines: ChatLine[]): ThreadItem[] {
  return feedOf(lines).flatMap((item): ThreadItem[] => {
    if (item.kind === 'answer') return [{ ts: item.ts, key: `answer:${item.id}`, item }];
    return SHOWN_ROLES.has(item.line.role) ? [{ ts: item.line.ts, key: `line:${item.line.id}`, item }] : [];
  });
}

interface Props { item: FeedItem; live: DraftPart[]; running: boolean; root: string }
export function ThreadLine({ item, live, running, root }: Props) {
  const t = useT();
  const time = new Date(item.kind === 'answer' ? item.ts : item.line.ts).toLocaleTimeString(t.time.locale, { hour: '2-digit', minute: '2-digit' });
  if (item.kind === 'answer') {
    return (
      <ChatMessage className="chat-line chat-answer" sender="assistant" name={`${t.chat.agent} · ${time}`}>
        <ChatMessageBubble variant="ghost">
          <div className="answer">
            <AnswerParts parts={item.parts} running={running} past={!running} root={root} />
            {live.map((part) => <LivePart key={part.key} part={part} />)}
          </div>
        </ChatMessageBubble>
      </ChatMessage>
    );
  }
  const { line } = item;
  if (line.role === 'decision') return <DecisionCard line={line} inTask />;
  if (line.role === 'failure') return <FailureLine line={line} />;
  if (line.role === 'system') return <ChatSystemMessage>{line.text} · {time}</ChatSystemMessage>;
  return (
    <ChatMessage className="chat-line" sender="user" name={`${t.chat.you} · ${time}`}>
      <ChatMessageBubble variant="filled"><SaidText text={line.text} /></ChatMessageBubble>
    </ChatMessage>
  );
}
