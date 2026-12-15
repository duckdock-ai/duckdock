import type { DraftDelta } from './turnParts.shared.js';

const BETWEEN_MESSAGES = '\n\n';

export interface ReplyPieces { drafted(parts: DraftDelta[]): string[]; said(text: string): string[]; whole(): string }

export function replyPieces(): ReplyPieces {
  const streamed = new Map<string, string>();
  const order: string[] = [];
  const settled: string[] = [];
  let sent = false;
  const opening = (piece: string): string => { const lead = sent ? BETWEEN_MESSAGES : ''; sent = true; return `${lead}${piece}`; };
  const drafted = (parts: DraftDelta[]): string[] => parts.flatMap((part) => {
    if (part.kind !== 'text' || part.replace || !part.delta) return [];
    const was = streamed.get(part.key);
    if (was === undefined) order.push(part.key);
    streamed.set(part.key, `${was ?? ''}${part.delta}`);
    return [was === undefined ? opening(part.delta) : part.delta];
  });
  const said = (text: string): string[] => {
    settled.push(text);
    const key = order.find((one) => text.startsWith(streamed.get(one) ?? ''));
    if (key === undefined) return [opening(text)];
    const rest = text.slice((streamed.get(key) ?? '').length);
    order.splice(order.indexOf(key), 1);
    streamed.delete(key);
    return rest ? [rest] : [];
  };
  return { drafted, said, whole: () => settled.join(BETWEEN_MESSAGES) };
}
