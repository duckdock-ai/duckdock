import { useEffect, useRef, useState } from 'react';
import { ChatLayoutScrollButton, useChatLayoutContext } from '@astryxdesign/core/Chat';
import type { ChatLine } from '../platform/api';
import { chatLineId } from '../platform/chatPlace';
import { useT } from '../platform/i18n';

const AT_BOTTOM_PX = 120;
const PROMPT_GONE_PX = 72;

const scroller = (ref: { current: HTMLElement | null } | undefined) => ref?.current ?? null;

function useScrolledUp(): boolean {
  const layout = useChatLayoutContext();
  const [up, setUp] = useState(false);
  useEffect(() => {
    const el = scroller(layout?.scrollContainerRef);
    if (!el) return undefined;
    const heard = () => setUp(el.scrollHeight - el.scrollTop - el.clientHeight > AT_BOTTOM_PX);
    heard();
    el.addEventListener('scroll', heard, { passive: true });
    return () => el.removeEventListener('scroll', heard);
  }, [layout]);
  return up;
}

export function JumpLatest({ count }: { count: number }) {
  const t = useT();
  const layout = useChatLayoutContext();
  const up = useScrolledUp();
  const [seen, setSeen] = useState(count);
  if (!up && seen !== count) setSeen(count);
  const fresh = up ? Math.max(0, count - seen) : 0;
  const jump = () => {
    const el = scroller(layout?.scrollContainerRef);
    el?.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };
  return <ChatLayoutScrollButton isVisible={up} {...(fresh ? { label: t.chat.newBelow(fresh) } : {})} onClick={jump} />;
}

export function FollowAsked({ line }: { line: ChatLine | undefined }) {
  const layout = useChatLayoutContext();
  const seen = useRef(line?.id);
  const id = line?.id;
  useEffect(() => {
    if (id === undefined || seen.current === id) return;
    seen.current = id;
    const el = scroller(layout?.scrollContainerRef);
    el?.scrollTo({ top: el.scrollHeight });
  }, [id, layout]);
  return null;
}

export function StickyPrompt({ line }: { line: ChatLine | undefined }) {
  const t = useT();
  const layout = useChatLayoutContext();
  const [seen, setSeen] = useState<{ id: number; above: boolean } | null>(null);
  const id = line?.id;
  useEffect(() => {
    const el = scroller(layout?.scrollContainerRef);
    if (!el || id === undefined) return undefined;
    const heard = () => {
      const target = document.getElementById(chatLineId(id));
      setSeen({ id, above: !!target && target.getBoundingClientRect().bottom < el.getBoundingClientRect().top + PROMPT_GONE_PX });
    };
    el.addEventListener('scroll', heard, { passive: true });
    return () => el.removeEventListener('scroll', heard);
  }, [id, layout]);
  if (!line || seen?.id !== line.id || !seen.above) return null;
  return (
    <button type="button" className="chat-sticky-prompt" title={t.chat.lastPromptHint} onClick={() => document.getElementById(chatLineId(line.id))?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>
      <span className="chat-sticky-label">{t.chat.lastPrompt}</span>
      <span className="chat-sticky-text">{line.text.replace(/\s+/g, ' ')}</span>
    </button>
  );
}
