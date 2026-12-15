import { deliver, type StreamHandlers } from '../../../server/src/platform/stream.shared.js';
import { HERE_REFUSE, stepOf, type HereAsk, type HereLineShown, type HereLive, type HereNow, type HereStep, type TurnChange } from '../../../server/src/here/here.shared.js';
import { theme } from '../lib/output.js';
import type { Entities, Event } from '../chat/client.js';
import type { Key, KeyName } from '../chat/keys.js';
import type { Footer } from '../chat/screen.js';
import { completeName, parseNamed } from '../chat/slash.js';
import { cut } from '../chat/status.js';
import { Talk } from '../chat/talk.js';
import { otherLine, stepLine } from '../chat/view.js';
import { w } from '../chat/words.js';
import { here } from './client.js';
import { HERE_SLASH, HERE_ALIASES, hereSlash } from './slash.js';
import { askLines, confirmsUndo, modeLabel, optionLabel, replyOf, stepLines, undoLines } from './view.js';

const HISTORY_LINES = 40;
const NOTHING: HereLive = { tool: '', pulse: null, context: null };
type Handlers = StreamHandlers<Entities>;

export class HereSession {
  readonly talk: Talk;
  private live: HereLive = NOTHING;
  private queued: string[] = [];
  private asking: HereAsk | null = null;
  private undoing = false;
  private noting = false;
  private steps = new Map<number, HereStep>();
  private whole: string[] | null = null;
  private seen = 0;

  constructor(public now: HereNow, out: NodeJS.WriteStream, readonly quit: () => void) {
    this.talk = new Talk(out, { footer: () => this.footer(), event: (event) => this.on(event), caughtUp: () => this.catchUp() });
  }

  get id() { return this.now.session.id; }
  get root() { return this.now.session.folder; }
  private get composer() { return this.talk.composer; }
  private get screen() { return this.talk.screen; }

  open() {
    this.talk.start();
    this.shown(this.now, HISTORY_LINES);
  }

  fail(e: unknown) { this.talk.fail(e); }
  close() { this.talk.close(); }
  restart(now: HereNow) { this.now = now; this.steps.clear(); this.talk.stream.reset(); this.asking = null; this.talk.print(['', theme.muted(w().here.newSession)]); this.shown(now, 0); }

  private shown(now: HereNow, tail: number) {
    const lines = tail > 0 ? now.lines.slice(-tail) : [];
    if (now.lines.length > lines.length && tail > 0) this.talk.print([theme.muted(w().here.continued(now.lines.length - lines.length))]);
    for (const line of lines) this.said(line, false);
    this.seen = now.lines.at(-1)?.id ?? 0;
    this.queued = now.queued;
    this.setBusy(now.busy);
    this.live = now.live;
    if (now.ask) this.asked(now.ask);
    this.screen.redraw();
  }

  private catchUp() {
    void here.get(this.id).then((now) => {
      for (const line of now.lines.filter((l) => l.id > this.seen)) this.said(line, true);
      this.now = now;
      this.queued = now.queued;
      this.setBusy(now.busy);
      this.screen.redraw();
    }, () => undefined);
  }

  private mine = (id: string) => id === this.id;
  private readonly handlers: Partial<Handlers> = {
    here_line: ({ session_id: id, line }) => { if (this.mine(id)) this.said(line, true); },
    here_step: ({ session_id: id, line, ok, output }) => { if (this.mine(id)) this.stepEnded(line, ok, output); },
    here_busy: ({ session_id: id, busy }) => { if (this.mine(id)) this.setBusy(busy); },
    here_live: ({ session_id: id, tool, pulse, context }) => { if (this.mine(id)) this.live = { tool, pulse, context }; },
    here_ask: ({ session_id: id, ask }) => { if (!this.mine(id)) return; if (ask) this.asked(ask); else { this.asking = null; this.noting = false; } },
    here_queue: ({ session_id: id, queued }) => { if (this.mine(id)) this.queued = queued; },
    here_returned: ({ session_id: id, texts }) => { if (this.mine(id)) this.talk.returned(texts); },
    here_session: ({ session_id: id }) => { if (this.mine(id)) void here.get(this.id).then((now) => { this.now = { ...now, lines: [] }; this.screen.redraw(); }, () => undefined); },
  };

  private on(event: Event) { deliver(this.handlers, event); }

  private said(line: HereLineShown, fresh: boolean) {
    if (fresh && line.id <= this.seen) return;
    this.seen = Math.max(this.seen, line.id);
    if (line.role === 'step') { this.stepSaid(line, fresh); return; }
    if (line.role === 'agent' || line.role === 'review') { this.flushSteps(); this.talk.answered(line.text); return; }
    if (line.role === 'user') { this.talk.said(line.text); return; }
    if (line.role === 'system') { this.talk.print([theme.muted(`  ${line.text}`)]); return; }
    this.flushSteps();
    this.talk.print(otherLine({ id: line.id, project_id: this.now.session.project_id, ts: line.ts, role: line.role, text: line.text, conversation_id: '' }));
  }

  private stepSaid(line: HereLineShown, fresh: boolean) {
    const step = stepOf(line.detail);
    if (!step) return;
    if (fresh && step.ok === null) { this.steps.set(line.id, step); return; }
    this.drawStep(step);
  }

  private drawStep(step: HereStep) {
    const drawn = stepLines(step, this.root, this.talk.width);
    if (drawn.whole) this.whole = drawn.whole;
    this.talk.print(drawn.lines);
  }

  private stepEnded(id: number, ok: boolean, output: string) {
    const step = this.steps.get(id);
    if (!step) return;
    this.steps.delete(id);
    this.drawStep({ ...step, ok, output });
  }

  private flushSteps() {
    const open = [...this.steps.values()];
    this.steps.clear();
    for (const step of open) this.drawStep(step);
  }

  private setBusy(busy: boolean) {
    if (!this.talk.working(busy) || busy) return;
    this.flushSteps();
    this.live = NOTHING;
  }

  private asked(ask: HereAsk) {
    if (this.asking?.id === ask.id) return;
    this.asking = ask;
    this.noting = false;
    this.talk.print(askLines(ask, this.root, this.talk.width));
  }

  private modeLabel(): string { return modeLabel(this.now.session); }

  private footer(): Footer {
    const width = this.talk.width;
    const { busy } = this.talk;
    const above = [...this.steps.values()].map((step) => cut(stepLine(`${step.name} ${JSON.stringify(step.input)}`, 'open', this.root), width));
    above.push(...this.talk.waiting(this.queued, width));
    const { session } = this.now;
    above.push(busy ? this.status() : theme.muted(cut(`  ${[this.modeLabel(), session.runtime, session.model].filter(Boolean).join(' · ')}`, width)));
    return this.talk.rows(above, this.asking !== null);
  }

  private status(): string {
    const { pulse, tool, context } = this.live;
    const activity = this.asking ? w().activity.waiting : tool || (pulse?.thinking ? w().activity.thinking : w().activity.writing);
    return this.talk.status({ activity, model: this.now.session.model || this.now.session.runtime, tokens: pulse?.tokens ?? 0, context, queued: this.queued.length, mode: this.modeLabel() });
  }

  key(key: Key) { return this.talk.key(key, (name) => this.named(name)); }

  private async named(name: KeyName) {
    const actions: Partial<Record<KeyName, () => unknown>> = {
      enter: () => this.submit(),
      tab: () => this.tab(),
      escape: () => this.escape(),
      backtab: () => hereSlash(this, 'mode', ''),
      expand: () => this.talk.print(this.whole ?? [theme.muted(w().here.nothingFolded)]),
      interrupt: () => (this.composer.text ? this.composer.set('') : this.asking || this.talk.busy ? this.escape() : this.quit()),
      eof: () => (this.composer.text ? undefined : this.quit()),
      redraw: () => this.screen.clear(),
    };
    const action = actions[name];
    if (action) await action();
    else this.composer.edit(name);
  }

  offerUndo(changes: TurnChange[]): string[] {
    this.undoing = changes.length > 0;
    return undoLines(changes, this.talk.width);
  }

  private async answerUndo(said: string) {
    this.undoing = false;
    if (!confirmsUndo(said)) { this.talk.print([theme.muted(`  ${w().here.undoKept}`)]); return; }
    await here.undo(this.id).catch((e) => this.fail(e));
  }

  private async escape() {
    if (this.undoing) { await this.answerUndo(''); return; }
    const ask = this.asking;
    if (ask) { this.asking = null; this.noting = false; await here.answer(ask.id, HERE_REFUSE, '').catch((e) => this.fail(e)); return; }
    if (this.talk.busy) await here.stop(this.id).catch((e) => this.fail(e));
  }

  private async tab() {
    const text = this.composer.text;
    if (text.startsWith('/')) { this.talk.completed(completeName(text, HERE_SLASH)); return; }
    if (!this.talk.busy || !text.trim()) return;
    this.composer.take();
    await here.send(this.id, text.trim(), true).catch((e) => { this.composer.putBack(text); this.fail(e); });
  }

  private async submit() {
    const text = this.composer.text.trim();
    if (!text) return;
    const parsed = parseNamed(text, HERE_SLASH, HERE_ALIASES);
    this.composer.take();
    if (this.undoing) { await this.answerUndo(text); return; }
    if (parsed.kind === 'slash') { await hereSlash(this, parsed.name, parsed.args).catch((e) => this.fail(e)); return; }
    const ask = this.asking;
    if (ask && this.noting) { await this.reply(ask, HERE_REFUSE, text); return; }
    const reply = ask ? replyOf(ask, text) : { kind: 'message' as const };
    if (ask && reply.kind === 'note') { this.noting = true; this.talk.print([theme.muted(w().here.notePrompt)]); return; }
    if (ask && reply.kind === 'answer') { await this.reply(ask, reply.answer, ''); return; }
    await here.send(this.id, text, false).then(() => { if (ask) this.talk.print([theme.muted(`  ${w().here.queuedWhileAsking}`)]); }, (e) => { this.composer.putBack(text); this.fail(e); });
  }

  private async reply(ask: HereAsk, answer: string, note: string) {
    this.asking = null;
    this.noting = false;
    this.talk.print([`${theme.bill('?')} ${theme.muted(w().here.answered(note || optionLabel(ask, answer)))}`]);
    await here.answer(ask.id, answer, note).catch((e) => this.fail(e));
  }
}
