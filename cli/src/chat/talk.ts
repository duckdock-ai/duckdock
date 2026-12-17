import { theme } from '../lib/output.js';
import { listen, type Event, type Listening } from './client.js';
import { Composer, drawText } from './composer.js';
import type { Key, KeyName } from './keys.js';
import { Stream } from './markdown.js';
import { footerRowAt, Screen, viewport, type Footer } from './screen.js';
import type { Completed } from './slash.js';
import { cut, statusLine, type Working } from './status.js';
import { ink, personLine } from './view.js';
import { w } from './words.js';

const TICK_MS = 100;
const MAX_TRANSCRIPT = 5000;
const WHEEL_LINES = 3;
const LEFT = 0;
const WHEEL_UP = 64;
const WHEEL_DOWN = 65;
const PROMPT = { first: '› ', next: '  ', width: 2 };
const ANSWER_PROMPT = { first: '? ', next: '  ', width: 2 };

export interface Talking { footer(): Footer; event(event: Event): void; caughtUp(): void; clicked?(row: number): Promise<void> }

export class Talk {
  readonly composer = new Composer();
  readonly screen: Screen;
  readonly stream = new Stream(ink);
  busy = false;
  since = 0;
  linked = true;
  private ticker: ReturnType<typeof setInterval> | undefined;
  private listening: Listening | undefined;
  private transcript: string[] = [];
  private scroll = 0;
  private clicking: number | null = null;

  constructor(out: NodeJS.WriteStream, private readonly owner: Talking) {
    this.screen = new Screen(out, () => owner.footer());
  }

  get width() { return this.screen.width - 1; }
  print(lines: string[]) {
    this.transcript.push(...lines);
    if (this.transcript.length > MAX_TRANSCRIPT) this.transcript.splice(0, this.transcript.length - MAX_TRANSCRIPT);
    this.screen.print(lines);
  }
  fail(e: unknown) { this.print([theme.error(e instanceof Error ? e.message : String(e))]); }
  lastAnswer = '';
  said(text: string) { this.print(['', ...personLine(text)]); }
  answered(text: string) { this.print(this.stream.said(text)); this.lastAnswer = text; }

  start() {
    this.screen.start();
    this.listening = listen((event) => { this.owner.event(event); this.screen.redraw(); }, (up) => this.linkChanged(up));
  }

  close() {
    clearInterval(this.ticker);
    this.listening?.stop();
    this.screen.restore();
  }

  private linkChanged(up: boolean) {
    if (up === this.linked) return;
    this.linked = up;
    this.print([theme.muted(up ? w().linkUp : w().linkDown)]);
    if (up) this.owner.caughtUp();
  }

  working(busy: boolean): boolean {
    if (busy === this.busy) return false;
    this.busy = busy;
    clearInterval(this.ticker);
    if (busy) {
      this.since = Date.now();
      this.ticker = setInterval(() => this.screen.redraw(), TICK_MS);
    } else this.stream.reset();
    return true;
  }

  waiting(queued: string[], width: number): string[] {
    return queued.map((text) => theme.muted(cut(`  ↳ ${w().queuedLine(text.replace(/\s+/g, ' '))}`, width)));
  }

  rows(above: string[], asking: boolean): Footer {
    const prompt = asking ? ANSWER_PROMPT : PROMPT;
    const lines = this.linked || this.busy ? above : [...above, theme.warn(cut(w().linkDown, this.width))];
    const drawn = drawText(this.composer.text, this.composer.cursor, this.width, prompt);
    const rows = [...lines, ...drawn.rows.map((row, at) => (at === 0 ? `${(asking ? theme.bill : theme.command)(prompt.first.trimEnd())} ${row.slice(prompt.width)}` : row))];
    return { rows, row: lines.length + drawn.row, column: drawn.column };
  }

  status(working: Omit<Working, 'elapsedMs'>): string {
    const sendsNow = this.composer.text.trim() || working.queued;
    return statusLine(
      { ...working, elapsedMs: Date.now() - this.since },
      { tokens: w().tokens, context: w().context, queued: w().queued, stop: sendsNow ? w().stopOrSend : w().stop },
      this.width, { spinner: theme.bill, muted: theme.muted },
    );
  }

  private scrollBy(lines: number) {
    const rows = Math.max(1, this.screen.height - 1);
    const view = viewport(this.transcript, this.scroll + lines, rows);
    this.scroll = view.scroll;
    if (!this.scroll) { this.screen.unpage(); return; }
    this.screen.page([...view.rows.map((row) => cut(row, this.width)), theme.muted(cut(w().scrollHint(view.from, view.to, this.transcript.length), this.width))]);
  }

  private async mouse(key: Extract<Key, { kind: 'mouse' }>) {
    if (!key.down) return;
    if (key.button === WHEEL_UP) { this.scrollBy(WHEEL_LINES); return; }
    if (key.button === WHEEL_DOWN) { this.scrollBy(-WHEEL_LINES); return; }
    if (key.button !== LEFT || this.scroll) return;
    this.clicking = key.y;
    this.screen.askCursor();
  }

  private async cursorAt(row: number) {
    const { clicking } = this;
    this.clicking = null;
    if (clicking === null) return;
    const at = footerRowAt(this.screen.current, row, clicking);
    if (at !== null) await this.owner.clicked?.(at);
  }

  async key(key: Key, named: (name: KeyName) => Promise<unknown>) {
    if (key.kind === 'mouse') { await this.mouse(key); return; }
    if (key.kind === 'cursor') { await this.cursorAt(key.row); this.screen.redraw(); return; }
    if (this.scroll) {
      this.scroll = 0;
      this.screen.unpage();
      if (key.kind === 'key' && key.name === 'escape') return;
    }
    if (key.kind === 'text') this.composer.insert(key.text);
    else if (key.kind === 'paste') this.composer.insert(key.text.replace(/\r\n?/g, '\n'));
    else await named(key.name);
    this.screen.redraw();
  }

  completed(done: Completed) {
    this.composer.set(done.line);
    if (done.options.length > 1) this.print([theme.muted(done.options.join('  '))]);
  }

  returned(texts: string[]) {
    for (const text of texts) this.composer.putBack(text);
    if (texts.length) this.print([theme.muted(w().returned)]);
  }
}
