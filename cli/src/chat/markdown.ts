export interface Ink { bold: (t: string) => string; italic: (t: string) => string; code: (t: string) => string; muted: (t: string) => string; heading: (t: string) => string }
export interface Shape { fenced: boolean }

const FENCE = /^\s*(```|~~~)\s*(\S*)/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^(\s*)[-*+]\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\([^)\s]+\))/g;
const LINK = /^\[([^\]]+)\]\(([^)\s]+)\)$/;
const BULLET_MARK = '•';
const QUOTE_MARK = '│';
const RULE_MARK = '─';
const RULE_WIDTH = 24;
const PAIR = 2;

function inline(text: string, ink: Ink): string {
  return text.replace(INLINE, (piece: string) => {
    if (piece.startsWith('`')) return ink.code(piece.slice(1, -1));
    if (piece.startsWith('**') || piece.startsWith('__')) return ink.bold(inline(piece.slice(PAIR, -PAIR), ink));
    const link = LINK.exec(piece);
    if (link) return `${link[1] ?? ''} ${ink.muted(`(${link[2] ?? ''})`)}`;
    return ink.italic(inline(piece.slice(1, -1), ink));
  });
}

export function renderLine(line: string, shape: Shape, ink: Ink): string {
  const fence = FENCE.exec(line);
  if (fence) { shape.fenced = !shape.fenced; return ink.muted(line.trim()); }
  if (shape.fenced) return ink.code(line);
  const heading = HEADING.exec(line);
  if (heading) return ink.heading(inline(heading[2] ?? '', ink));
  if (RULE.test(line)) return ink.muted(RULE_MARK.repeat(RULE_WIDTH));
  if (line.includes('|') && TABLE_RULE.test(line)) return ink.muted(line);
  const bullet = BULLET.exec(line);
  if (bullet) return `${bullet[1] ?? ''}${BULLET_MARK} ${inline(bullet[2] ?? '', ink)}`;
  const quote = QUOTE.exec(line);
  if (quote) return `${ink.muted(QUOTE_MARK)} ${ink.italic(inline(quote[1] ?? '', ink))}`;
  return inline(line, ink);
}

export interface Finished { lines: string[]; next: number }
export function finishedLines(text: string, from: number): Finished {
  const end = text.lastIndexOf('\n');
  if (end < from) return { lines: [], next: from };
  return { lines: text.slice(from, end).split('\n'), next: end + 1 };
}

export class Stream {
  private printed = 0;
  private streamed = '';
  private shape: Shape = { fenced: false };
  constructor(private readonly ink: Ink) {}

  draft(text: string): string[] {
    if (text.length < this.printed) this.printed = 0;
    const done = finishedLines(text, this.printed);
    this.printed = done.next;
    if (!done.lines.length) return [];
    const opening = this.streamed === '';
    this.streamed += `${done.lines.join('\n')}\n`;
    return this.render(done.lines, opening);
  }

  said(text: string): string[] {
    const whole = text.endsWith('\n') ? text : `${text}\n`;
    if (this.streamed.startsWith(whole)) {
      this.streamed = this.streamed.slice(whole.length);
      if (!this.streamed) this.shape = { fenced: false };
      return [];
    }
    const continues = this.streamed !== '' && whole.startsWith(this.streamed);
    const rest = continues ? whole.slice(this.streamed.length) : whole;
    this.streamed = '';
    const shown = this.render(rest.replace(/\n$/, '').split('\n'), !continues);
    this.shape = { fenced: false };
    return shown;
  }

  reset() { this.printed = 0; this.streamed = ''; this.shape = { fenced: false }; }

  private render(lines: string[], opening: boolean): string[] {
    const shown = lines.map((line) => renderLine(line, this.shape, this.ink));
    return opening ? ['', ...shown] : shown;
  }
}
