const ELLIPSIS = '…';

export function middleCut(text: string, most: number): string {
  if (text.length <= most) return text;
  const head = Math.ceil((most - ELLIPSIS.length) / 2);
  return `${text.slice(0, head)}${ELLIPSIS}${text.slice(text.length - (most - ELLIPSIS.length - head))}`;
}
