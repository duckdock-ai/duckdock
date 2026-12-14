import { theme } from '../lib/output.js';
import { listen, type Event, type Listening } from './client.js';
import { Composer, drawText } from './composer.js';
import type { Key, KeyName } from './keys.js';
import { Stream } from './markdown.js';
import { Screen, type Footer } from './screen.js';
import type { Completed } from './slash.js';
import { cut, statusLine, type Working } from './status.js';
import { ink, personLine } from './view.js';
import { w } from './words.js';

const TICK_MS = 100;
const PROMPT = { first: '› ', next: '  ', width: 2 };
const ANSWER_PROMPT = { first: '? ', next: '  ', width: 2 };

export interface Talking { footer(): Footer; event(event: Event): void; caughtUp(): void }

export class Talk {
  readonly composer = new Composer();
  readonly screen: Screen;
  readonly stream = new Stream(ink);
  busy = false;
  since = 0;
  linked = true;
  private ticker: ReturnType<typeof setInterval> | undefined;
  private listening: Listening | undefined;

  constructor(out: NodeJS.WriteStream, private readonly owner: Talking) {
    this.screen = new Screen(out, () => owner.footer());
  }

  get width() { return this.screen.width - 1; }
  print(lines: string[]) { this.screen.print(lines); }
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

  async key(key: Key, named: (name: KeyName) => Promise<unknown>) {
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
