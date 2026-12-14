import type { KeyName } from './keys.js';

const WORD = /[\p{L}\p{N}_]/u;
const MAX_HISTORY = 200;

export interface Drawn { rows: string[]; row: number; column: number }

export class Composer {
  text = '';
  cursor = 0;
  private history: string[] = [];
  private browsing = -1;
  private unsent = '';

  set(text: string) { this.text = text; this.cursor = text.length; this.browsing = -1; }
  insert(piece: string) { this.text = this.text.slice(0, this.cursor) + piece + this.text.slice(this.cursor); this.cursor += piece.length; }
  take(): string { const text = this.text; this.remember(text); this.set(''); return text; }
  putBack(text: string) { this.set(this.text.trim() ? `${this.text.trimEnd()}\n${text}` : text); }

  remember(text: string) {
    const kept = text.trim();
    if (!kept || this.history.at(-1) === kept) return;
    this.history = [...this.history, kept].slice(-MAX_HISTORY);
  }

  edit(name: KeyName): boolean {
    const before = this.text.slice(0, this.cursor);
    const after = this.text.slice(this.cursor);
    if (name === 'backspace') { if (this.cursor > 0) { this.text = before.slice(0, -1) + after; this.cursor -= 1; } return true; }
    if (name === 'delete') { this.text = before + after.slice(1); return true; }
    if (name === 'left') { this.cursor = Math.max(0, this.cursor - 1); return true; }
    if (name === 'right') { this.cursor = Math.min(this.text.length, this.cursor + 1); return true; }
    if (name === 'home') { this.cursor = before.lastIndexOf('\n') + 1; return true; }
    if (name === 'end') { const end = after.indexOf('\n'); this.cursor = end < 0 ? this.text.length : this.cursor + end; return true; }
    if (name === 'wordLeft') { this.cursor = this.wordStart(); return true; }
    if (name === 'wordRight') { this.cursor = this.wordEnd(); return true; }
    if (name === 'deleteWord') { const start = this.wordStart(); this.text = this.text.slice(0, start) + after; this.cursor = start; return true; }
    if (name === 'killStart') { const start = before.lastIndexOf('\n') + 1; this.text = this.text.slice(0, start) + after; this.cursor = start; return true; }
    if (name === 'killEnd') { const end = after.indexOf('\n'); this.text = before + (end < 0 ? '' : after.slice(end)); return true; }
    if (name === 'newline') { this.insert('\n'); return true; }
    if (name === 'up' || name === 'down') return this.move(name);
    return false;
  }

  private move(name: 'up' | 'down'): boolean {
    const onFirst = !this.text.slice(0, this.cursor).includes('\n');
    const onLast = !this.text.slice(this.cursor).includes('\n');
    if (name === 'up' && !onFirst) { this.cursor = this.lineAbove(); return true; }
    if (name === 'down' && !onLast) { this.cursor = this.lineBelow(); return true; }
    if (!this.history.length) return true;
    if (this.browsing < 0) { if (name === 'down') return true; this.unsent = this.text; this.browsing = this.history.length; }
    this.browsing = Math.min(this.history.length, Math.max(0, this.browsing + (name === 'up' ? -1 : 1)));
    const shown = this.browsing === this.history.length ? this.unsent : this.history[this.browsing] ?? '';
    const keep = this.browsing;
    this.set(shown);
    this.browsing = keep === this.history.length ? -1 : keep;
    return true;
  }

  private lineAbove(): number {
    const start = this.text.lastIndexOf('\n', this.cursor - 1);
    const column = this.cursor - start - 1;
    const above = this.text.lastIndexOf('\n', start - 1);
    return Math.min(above + 1 + column, start);
  }

  private lineBelow(): number {
    const start = this.text.lastIndexOf('\n', this.cursor - 1);
    const column = this.cursor - start - 1;
    const next = this.text.indexOf('\n', this.cursor);
    const after = this.text.indexOf('\n', next + 1);
    return Math.min(next + 1 + column, after < 0 ? this.text.length : after);
  }

  private wordStart(): number {
    let at = this.cursor;
    while (at > 0 && !WORD.test(this.text[at - 1] ?? '')) at -= 1;
    while (at > 0 && WORD.test(this.text[at - 1] ?? '')) at -= 1;
    return at;
  }

  private wordEnd(): number {
    let at = this.cursor;
    while (at < this.text.length && !WORD.test(this.text[at] ?? '')) at += 1;
    while (at < this.text.length && WORD.test(this.text[at] ?? '')) at += 1;
    return at;
  }
}

export function drawText(text: string, cursor: number, width: number, prompt: { first: string; next: string; width: number }): Drawn {
  const room = Math.max(1, width - prompt.width);
  const rows: string[] = [];
  let row = 0;
  let column = prompt.width;
  let current = '';
  let used = 0;
  const close = () => { rows.push(`${rows.length ? prompt.next : prompt.first}${current}`); current = ''; used = 0; };
  [...text, ''].forEach((char, at) => {
    if (at === cursor) { row = rows.length; column = prompt.width + used; }
    if (char === '\n') { close(); return; }
    const wide = Bun.stringWidth(char);
    if (used + wide > room) { close(); if (at === cursor) { row = rows.length; column = prompt.width; } }
    current += char;
    used += wide;
  });
  close();
  return { rows, row, column };
}
