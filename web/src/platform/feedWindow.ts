export const FEED_PAGE = 60;
const NOT_SENT = -1;

export function feedStart(total: number, shown: number, sentTo: number): number {
  const tail = Math.max(0, total - shown);
  return sentTo > NOT_SENT ? Math.min(tail, sentTo) : tail;
}

export const feedGrown = (shown: number, total: number): number => Math.min(total, shown + FEED_PAGE);
