import type { Draft } from '../../../server/src/platform/draft.shared.js';
import { theme } from '../lib/output.js';
import { deliver, type StreamHandlers } from '../../../server/src/platform/stream.shared.js';
import { chat, listen, type ChatQuestion, type Entities, type Event, type Line, type Listening, type Pulse, type Queued } from './client.js';
import { Composer, drawText } from './composer.js';
import type { Key } from './keys.js';
import { Stream } from './markdown.js';
import { Screen, type Footer } from './screen.js';
import { complete, parseSlash } from './slash.js';
import { cut, statusLine } from './status.js';
import { answerOf, decision, draftLines, ink, otherLine, personLine, questionLines, stepLine, type StepMark } from './view.js';
import { w } from './words.js';
import type { Desk } from './desk.js';

const TICK_MS = 100;
type Handlers = StreamHandlers<Entities>;
const HISTORY_LINES = 12;
const PROMPT = { first: '› ', next: '  ', width: 2 };
const ANSWER_PROMPT = { first: '? ', next: '  ', width: 2 };

interface Live { text: string; tool: string; pulse: Pulse | null }
const IDLE: Live = { text: '', tool: '', pulse: null };
interface Asking { question: ChatQuestion; at: number; answers: Record<string, string> }

export class ChatSession {
  readonly composer = new Composer();
  readonly screen: Screen;
  private readonly stream = new Stream(ink);
  private conversation = '';
  private busy = false;
  private since = 0;
  private live: Live = IDLE;
  private asking: Asking | null = null;
  private queued: Queued[] = [];
  private steps = new Map<number, string>();
  private decided: { id: number; count: number } | null = null;
  private linked = true;
  private ticker: ReturnType<typeof setInterval> | undefined;
  private listening: Listening | undefined;
  private seen = 0;
  lastAnswer = '';

  constructor(private readonly desk: Desk, out: NodeJS.WriteStream, readonly quit: () => void) {
    this.screen = new Screen(out, () => this.footer());
  }

  get projectId() { return this.desk.project.id; }
  get isBusy() { return this.busy; }
  private step(text: string, mark: StepMark) { return cut(stepLine(text, mark, this.desk.project.repo_path), this.screen.width - 1); }

  async open() {
    this.screen.start();
    await this.load(HISTORY_LINES);
    this.listening = listen((event) => this.on(event), (up) => this.linkChanged(up));
  }

  close() {
    clearInterval(this.ticker);
    this.listening?.stop();
    this.screen.restore();
  }

  print(lines: string[]) { this.screen.print(lines); }
  fail(e: unknown) { this.print([theme.error(e instanceof Error ? e.message : String(e))]); }

  private async load(tail: number) {
    const now = await chat.now(this.projectId);
    this.conversation = now.conversation;
    this.queued = now.queued;
    const shown = tail > 0 ? now.messages.slice(-tail) : [];
    if (tail > 0 && now.messages.length > shown.length) this.print([theme.muted(w().earlier(now.messages.length - shown.length))]);
    for (const line of shown) this.said(line, false);
    this.seen = now.messages.at(-1)?.id ?? 0;
    this.setBusy(now.busy);
    if (now.question) this.ask(now.question);
    await this.desk.refreshContext();
    this.screen.redraw();
  }

  private linkChanged(up: boolean) {
    if (up === this.linked) return;
    this.linked = up;
    this.print([theme.muted(up ? w().linkUp : w().linkDown)]);
    if (up) void this.catchUp();
  }

  private async catchUp() {
    const now = await chat.now(this.projectId).catch(() => null);
    if (!now) return;
    for (const line of now.messages.filter((l) => l.id > this.seen)) this.said(line, true);
    this.queued = now.queued;
    this.setBusy(now.busy);
    this.screen.redraw();
  }

  private mine = (projectId: string) => projectId === this.projectId;
  private forMe = (person: string | null) => person === null || person === this.desk.person;
  private readonly handlers: Partial<Handlers> = {
    chat: ({ message }) => { if (this.mine(message.project_id)) this.said(message, true); },
    draft: ({ project_id: id, person, draft, ended }) => { if (this.mine(id) && this.forMe(person)) this.drafted(draft, ended); },
    state: () => { void this.desk.refresh().then(() => this.screen.redraw()); },
    chat_busy: ({ project_id: id, busy }) => { if (this.mine(id)) this.setBusy(busy); },
    chat_draft: ({ project_id: id, text, tool, pulse }) => { if (this.mine(id)) this.drafting({ text, tool, pulse }); },
    chat_step: ({ project_id: id, line, ok }) => { if (this.mine(id)) this.stepEnded(line, ok ? 'ok' : 'failed'); },
    chat_question: ({ project_id: id, question }) => { if (!this.mine(id)) return; if (question) this.ask(question); else this.asking = null; },
    chat_queue: ({ project_id: id }) => { if (this.mine(id)) void chat.now(this.projectId).then((now) => { this.queued = now.queued; this.screen.redraw(); }, () => undefined); },
    chat_returned: ({ project_id: id, person, items }) => {
      if (!this.mine(id) || !this.forMe(person)) return;
      for (const item of items) this.composer.putBack(item.text);
      if (items.length) this.print([theme.muted(w().returned)]);
    },
    chat_cleared: ({ project_id: id }) => { if (this.mine(id)) void this.restart(); },
  };

  private on(event: Event) {
    deliver(this.handlers, event);
    this.screen.redraw();
  }

  private async restart() {
    this.steps.clear();
    this.stream.reset();
    this.decided = null;
    this.print(['', theme.muted(w().newConversation)]);
    await this.load(0);
  }

  private said(line: Line, fresh: boolean) {
    if (line.id <= this.seen && fresh) return;
    this.seen = Math.max(this.seen, line.id);
    if (line.conversation_id !== this.conversation && fresh) return;
    if (line.role === 'tool') { if (fresh) this.steps.set(line.id, line.text); else this.print([this.step(line.text, 'unknown')]); return; }
    if (line.role === 'agent' || line.role === 'summary') this.flushSteps();
    if (line.role === 'agent') {
      this.print(this.stream.said(line.text));
      this.lastAnswer = line.text;
      return;
    }
    if (line.role === 'user') { this.print(['', ...personLine(line.text)]); return; }
    if (line.role === 'decision') this.decisionShown(line);
    this.print(otherLine(line));
  }

  private decisionShown(line: Line) {
    const found = decision.safeParse((() => { try { return JSON.parse(line.text) as unknown; } catch { return null; } })());
    const open = found.success && (found.data.chosen === null || found.data.chosen === undefined) && !found.data.outdated;
    this.decided = open && found.success ? { id: line.id, count: found.data.options.length } : null;
  }

  private drafting(live: Live) {
    this.live = live;
    const lines = this.stream.draft(live.text);
    if (lines.length) { this.flushSteps(); this.print(lines); }
  }

  private stepEnded(id: number, mark: StepMark) {
    const text = this.steps.get(id);
    if (text === undefined) return;
    this.steps.delete(id);
    this.print([this.step(text, mark)]);
  }

  private flushSteps() {
    if (!this.steps.size) return;
    const open = [...this.steps.values()];
    this.steps.clear();
    this.print(open.map((text) => this.step(text, 'unknown')));
  }

  private setBusy(busy: boolean) {
    if (busy === this.busy) return;
    this.busy = busy;
    clearInterval(this.ticker);
    if (busy) {
      this.since = Date.now();
      this.ticker = setInterval(() => this.screen.redraw(), TICK_MS);
      return;
    }
    this.flushSteps();
    this.live = IDLE;
    this.stream.reset();
    void this.desk.refreshContext().then(() => this.screen.redraw());
  }

  private ask(question: ChatQuestion) {
    if (this.asking?.question.id === question.id) return;
    this.asking = { question, at: 0, answers: {} };
    this.print(['', ...questionLines(question, this.screen.width - 1), theme.muted(w().answerHint)]);
  }

  private drafted(draft: Draft | null, ended: { saved: string | null } | null) {
    if (draft) this.print(['', ...draftLines(draft)]);
    if (ended?.saved) this.print([theme.muted(`  ${w().draftSaved(ended.saved)}`)]);
  }

  private footer(): Footer {
    const width = this.screen.width - 1;
    const above: string[] = [];
    for (const text of this.steps.values()) above.push(this.step(text, 'open'));
    const unfinished = this.live.text.slice(this.live.text.lastIndexOf('\n') + 1);
    if (this.busy && unfinished.trim()) above.push(theme.muted(cut(unfinished, width)));
    for (const q of this.queued) above.push(theme.muted(cut(`  ↳ ${w().queuedLine(q.text.replace(/\s+/g, ' '))}`, width)));
    if (this.busy) above.push(this.status(width));
    else if (!this.linked) above.push(theme.warn(cut(w().linkDown, width)));
    const prompt = this.asking ? ANSWER_PROMPT : PROMPT;
    const drawn = drawText(this.composer.text, this.composer.cursor, width, prompt);
    const rows = [...above, ...drawn.rows.map((row, at) => (at === 0 ? `${(this.asking ? theme.bill : theme.command)(prompt.first.trimEnd())} ${row.slice(prompt.width)}` : row))];
    return { rows, row: above.length + drawn.row, column: drawn.column };
  }

  private status(width: number): string {
    const pulse = this.live.pulse;
    const activity = this.asking ? w().activity.waiting : this.live.tool ? this.live.tool : pulse?.thinking ? w().activity.thinking : this.live.text ? w().activity.writing : w().activity.thinking;
    const sendsNow = this.composer.text.trim() || this.queued.length;
    return statusLine(
      { activity, elapsedMs: Date.now() - this.since, model: this.desk.model, tokens: pulse?.tokens ?? 0, context: this.desk.context, queued: this.queued.length },
      { tokens: w().tokens, context: w().context, queued: w().queued, stop: sendsNow ? w().stopOrSend : w().stop },
      width, { spinner: theme.bill, muted: theme.muted },
    );
  }

  async key(key: Key) {
    if (key.kind === 'text') this.composer.insert(key.text);
    else if (key.kind === 'paste') this.composer.insert(key.text.replace(/\r\n?/g, '\n'));
    else await this.named(key.name);
    this.screen.redraw();
  }

  private async named(name: Extract<Key, { kind: 'key' }>['name']) {
    if (name === 'enter') return this.submit();
    if (name === 'tab') return this.tab();
    if (name === 'escape') return this.escape();
    if (name === 'interrupt') return this.composer.text ? this.composer.set('') : this.asking || this.busy ? this.escape() : this.quit();
    if (name === 'eof') return this.composer.text ? undefined : this.quit();
    if (name === 'redraw') return this.screen.clear();
    this.composer.edit(name);
    return undefined;
  }

  private async escape() {
    if (this.asking) { const { question } = this.asking; this.asking = null; await chat.dismiss(this.projectId, question.id).then(() => this.print([theme.muted(w().questionAside)]), (e) => this.fail(e)); return; }
    if (this.busy) await chat.stop(this.projectId).catch((e) => this.fail(e));
  }

  private async tab() {
    const text = this.composer.text;
    if (text.startsWith('/')) {
      const done = complete(text, this.desk.known());
      this.composer.set(done.line);
      if (done.options.length > 1) this.print([theme.muted(done.options.join('  '))]);
      return;
    }
    if (!this.busy) return;
    if (text.trim()) { this.composer.take(); await chat.send(this.projectId, text.trim(), true).catch((e) => { this.composer.putBack(text); this.fail(e); }); return; }
    const [first] = this.queued;
    if (first) await chat.sendQueuedNow(this.projectId, first.id).catch((e) => this.fail(e));
  }

  private async submit() {
    const text = this.composer.text.trim();
    if (!text) return;
    const parsed = parseSlash(text);
    if (parsed.kind === 'slash') { this.composer.take(); await this.desk.slash(parsed.name, parsed.args, this).catch((e) => this.fail(e)); return; }
    if (this.asking) { this.composer.take(); await this.answer(text); return; }
    if (this.decided && /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= this.decided.count) {
      this.composer.take();
      const { id } = this.decided;
      this.decided = null;
      await chat.decide(this.projectId, id, Number(text) - 1).catch((e) => this.fail(e));
      return;
    }
    this.composer.take();
    await chat.send(this.projectId, text, false).catch((e) => { this.composer.putBack(text); this.fail(e); });
  }

  private async answer(said: string) {
    const asking = this.asking;
    const q = asking?.question.questions[asking.at];
    if (!asking || !q) return;
    asking.answers[q.question] = answerOf(q, said);
    this.print([`${theme.bill('?')} ${theme.muted('→')} ${asking.answers[q.question]}`]);
    asking.at += 1;
    if (asking.at < asking.question.questions.length) return;
    this.asking = null;
    await chat.answer(this.projectId, asking.question.id, asking.answers).catch((e) => this.fail(e));
  }

}
