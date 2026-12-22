const OPEN = '<think>';
const CLOSE = '</think>';

export interface ThinkSplit { thought: string; text: string }
const NOTHING: ThinkSplit = { thought: '', text: '' };

function withoutTagStart(text: string, final: boolean): string {
  if (final) return text;
  for (let size = Math.min(CLOSE.length - 1, text.length); size > 0; size -= 1) if (CLOSE.startsWith(text.slice(-size))) return text.slice(0, -size);
  return text;
}

export function splitThinking(all: string, final: boolean): ThinkSplit {
  const close = all.indexOf(CLOSE);
  const lead = all.trimStart();
  if (close >= 0) return { thought: all.slice(0, close).trimStart().replace(OPEN, ''), text: all.slice(close + CLOSE.length).trimStart() };
  if (lead.startsWith(OPEN)) return { thought: withoutTagStart(lead.slice(OPEN.length), final), text: '' };
  if (!final && (OPEN.startsWith(lead) || CLOSE.startsWith(lead))) return NOTHING;
  return { thought: '', text: withoutTagStart(all, final) };
}

export const withoutThinking = (text: string): string => splitThinking(text, true).text;

export function thinkStream() {
  let all = '';
  let shown: ThinkSplit = NOTHING;
  const grown = (before: string, after: string) => (after.startsWith(before) ? after.slice(before.length) : after);
  return {
    take(content: string, final = false): ThinkSplit {
      all += content;
      const now = splitThinking(all, final);
      const fresh = { thought: grown(shown.thought, now.thought), text: grown(shown.text, now.text) };
      shown = now;
      return fresh;
    },
    text: () => splitThinking(all, true).text,
  };
}
