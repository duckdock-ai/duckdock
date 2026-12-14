const FENCE = /^\s*(```+|~~~+)/;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const OPEN_LINK = /\[[^\]\n]*(\]\([^)\n]*)?$/;
const STRONG = /\*\*/g;
const CODE_TICK = /`/g;

function openFence(lines: string[]): string | null {
  let open: string | null = null;
  for (const line of lines) {
    const mark = FENCE.exec(line)?.[1];
    if (!mark) continue;
    if (open === null) open = mark;
    else if (mark.startsWith(open)) open = null;
  }
  return open;
}

function withoutTableInProgress(lines: string[]): string[] {
  let start = lines.length;
  while (start > 0 && lines[start - 1]?.includes('|')) start -= 1;
  const block = lines.slice(start);
  if (!block.length) return lines;
  const ruled = block.length > 1 && TABLE_RULE.test(block[1] ?? '');
  return ruled ? lines : lines.slice(0, start);
}

function closedInline(paragraph: string): string {
  const linked = paragraph.replace(OPEN_LINK, '');
  const strong = (linked.match(STRONG) ?? []).length % 2 === 1 ? '**' : '';
  const ticks = (linked.replace(/```/g, '').match(CODE_TICK) ?? []).length % 2 === 1 ? '`' : '';
  return `${linked}${ticks}${strong}`;
}

export function settledMarkdown(text: string): string {
  const lines = text.split('\n');
  const fence = openFence(lines);
  if (fence !== null) return `${text}\n${fence}`;
  const finished = text.endsWith('\n');
  const last = finished ? '' : (lines.pop() ?? '');
  const table = last.trimStart().startsWith('|');
  const kept = withoutTableInProgress(lines);
  if (kept.length < lines.length || table) return kept.join('\n');
  const head = kept.join('\n');
  if (!last) return head;
  return `${head}${head ? '\n' : ''}${closedInline(last)}`;
}
