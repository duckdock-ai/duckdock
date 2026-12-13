import { useEffect, useState } from 'react';
import { useT } from '../platform/i18n';

const FOLD_CHARS = 900;
const FOLD_LINES = 12;
const QUOTE_GAP = 8;

interface Unsent { key: string; text: string }
const EMPTY: Unsent = { key: '', text: '' };
export const draftKey = (projectId: string, conversationId: string) => (conversationId ? `duckdock.draft.${projectId}.${conversationId}` : '');
const linesOf = (text: string) => text.split('\n').length;
const isLong = (text: string, chars: number, lines: number) => text.length > chars || linesOf(text) > lines;

function stored(key: string): Unsent {
  try {
    const kept = JSON.parse((key && localStorage.getItem(key)) || '{}') as Partial<Unsent>;
    return { key, text: typeof kept.text === 'string' ? kept.text : '' };
  } catch { return { ...EMPTY, key }; }
}
export function keepDraft(key: string, text: string) {
  if (key && text) localStorage.setItem(key, JSON.stringify({ text }));
}

export function useUnsent(key: string) {
  const [held, setHeld] = useState<Unsent>(EMPTY);
  const now = held.key === key ? held : stored(key);
  useEffect(() => {
    if (!held.key) return;
    if (held.text) localStorage.setItem(held.key, JSON.stringify({ text: held.text }));
    else localStorage.removeItem(held.key);
  }, [held]);
  const change = (next: (was: Unsent) => Partial<Unsent>) => setHeld((h) => { const was = h.key === key ? h : stored(key); return { ...was, ...next(was), key }; });
  const setDraft = (next: string | ((was: string) => string)) => change((was) => ({ text: typeof next === 'function' ? next(was.text) : next }));
  return { draft: now.text, setDraft, clear: () => change(() => ({ text: '' })) };
}

export function SaidText({ text }: { text: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!isLong(text, FOLD_CHARS, FOLD_LINES)) return <>{text}</>;
  return (
    <>
      <span className={open ? 'said-text' : 'said-text folded'}>{text}</span>
      <button type="button" className="said-more" onClick={() => setOpen(!open)}>{open ? t.chat.showLess : t.chat.showAll(linesOf(text))}</button>
    </>
  );
}

interface Spot { x: number; y: number; text: string }
export const quoted = (text: string) => `${text.trim().split('\n').map((line) => `> ${line}`).join('\n')}\n\n`;

export function QuoteSelection({ onQuote }: { onQuote: (text: string) => void }) {
  const t = useT();
  const [spot, setSpot] = useState<Spot | null>(null);
  useEffect(() => {
    const look = () => {
      const picked = document.getSelection();
      const text = picked?.toString().trim() ?? '';
      const from = picked?.anchorNode?.parentElement?.closest('.chat-line');
      if (!picked || !text || !from || !picked.rangeCount) { setSpot(null); return; }
      const box = picked.getRangeAt(0).getBoundingClientRect();
      setSpot({ x: box.left + box.width / 2, y: box.top - QUOTE_GAP, text });
    };
    const hide = () => setSpot(null);
    document.addEventListener('mouseup', look);
    document.addEventListener('keyup', look);
    document.addEventListener('scroll', hide, true);
    return () => { document.removeEventListener('mouseup', look); document.removeEventListener('keyup', look); document.removeEventListener('scroll', hide, true); };
  }, []);
  if (!spot) return null;
  return (
    <button
      type="button" className="quote-pop" style={{ left: spot.x, top: spot.y }}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => { onQuote(spot.text); document.getSelection()?.removeAllRanges(); setSpot(null); }}
    >{t.chat.quote}</button>
  );
}
