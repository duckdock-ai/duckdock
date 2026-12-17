import type { Draft } from '../../../server/src/platform/draft.shared.js';
import { theme } from '../lib/output.js';
import { conversationOf, deliver, type StreamHandlers } from '../../../server/src/platform/stream.shared.js';
import { proposalOf } from '../../../server/src/chat/proposal.shared.js';
import { withDeltas, withoutSettled, type DraftPart } from '../../../server/src/chat/turnParts.shared.js';
import { chat, signedPerson, taskShape, type ChatQuestion, type Entities, type Event, type Line, type Pulse, type Queued, type Task } from './client.js';
import type { Key } from './keys.js';
import type { Footer } from './screen.js';
import { complete, parseSlash } from './slash.js';
import { agentRows, statusBar, taskPanel, waitWord, type PanelPaint } from './panel.js';
import { cut } from './status.js';
import { Talk } from './talk.js';
import { answerOf, decision, draftLines, otherLine, proposalOutcome, questionLines, stepLine, type StepMark } from './view.js';
import { w } from './words.js';
import type { Desk } from './desk.js';

type Handlers = StreamHandlers<Entities>;
const HISTORY_LINES = 12;
const CLOCK_MS = 1000;
const SHORT_ROWS = 24;
const PANEL_ROWS = 8;
const AGENT_ROWS = 3;
const THREAD_LINES = 20;
const BACK_LINES = 6;
const SHORT_ID = 8;
const DO_MARK = 'do';
const CARD_ROLES = ['action', 'proposal'];
const PAINT: PanelPaint = { strong: theme.heading, muted: theme.muted, run: theme.bill, wait: theme.warn, stuck: theme.error };

interface Live { text: string; tool: string; pulse: Pulse | null }
const IDLE: Live = { text: '', tool: '', pulse: null };
interface Asking { question: ChatQuestion; at: number; answers: Record<string, string> }

export class ChatSession {
  private readonly talk: Talk;
  private conversation = '';
  private live: Live = IDLE;
  private parts: DraftPart[] = [];
  private asking: Asking | null = null;
  private queued: Queued[] = [];
  private steps = new Map<number, string>();
  private decided: { id: number; count: number } | null = null;
  private seen = 0;
  private clock: ReturnType<typeof setInterval> | undefined;
  private cards = new Map<number, string>();
  private offered: number | null = null;
  private thread: Task | null = null;
  private marks: (string | null)[] = [];
  get lastAnswer() { return this.talk.lastAnswer; }

  constructor(private readonly desk: Desk, out: NodeJS.WriteStream, readonly quit: () => void) {
    this.talk = new Talk(out, { footer: () => this.footer(), event: (event) => this.on(event), caughtUp: () => { void this.catchUp(); }, clicked: (row) => this.clicked(row) });
  }

  get projectId() { return this.desk.project.id; }
  get isBusy() { return this.talk.busy; }
  private get composer() { return this.talk.composer; }
  private get screen() { return this.talk.screen; }
  private get stream() { return this.talk.stream; }
  private step(text: string, mark: StepMark) { return cut(stepLine(text, mark, this.desk.project.repo_path), this.talk.width); }

  async open() {
    this.desk.person = await signedPerson();
    this.talk.start();
    await this.load(HISTORY_LINES);
    await this.workChanged();
  }

  close() { clearInterval(this.clock); this.talk.close(); }

  private async workChanged() {
    await this.desk.refreshWork();
    const running = (this.desk.work?.running.length ?? 0) > 0;
    if (running && !this.clock) this.clock = setInterval(() => this.screen.redraw(), CLOCK_MS);
    if (!running && this.clock) { clearInterval(this.clock); this.clock = undefined; }
    this.screen.redraw();
  }
  print(lines: string[]) { this.talk.print(lines); }
  fail(e: unknown) { this.talk.fail(e); }

  private get inThread() { return this.thread ? this.conversation : undefined; }
  private read() {
    const { thread } = this;
    return thread ? chat.thread(thread.id).then((now) => ({ busy: false, question: null, queued: [], ...now })) : chat.now(this.projectId);
  }

  private async load(tail: number) {
    const now = await this.read();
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

  private async catchUp() {
    const now = await this.read().catch(() => null);
    if (!now) return;
    for (const line of now.messages.filter((l) => l.id > this.seen)) this.said(line, true);
    this.queued = now.queued;
    this.setBusy(now.busy);
    if (now.busy) this.parts = now.live?.parts ?? [];
    this.screen.redraw();
  }

  private writing() { return this.parts.find((part) => part.kind === 'text')?.text ?? ''; }

  private mine = (projectId: string) => projectId === this.projectId;
  private here = (event: { project_id: string }) => this.mine(event.project_id) && (conversationOf(event) ?? this.conversation) === this.conversation;
  private forMe = (person: string | null) => person === null || person === this.desk.person;
  private readonly handlers: Partial<Handlers> = {
    chat: ({ message }) => { if (this.mine(message.project_id)) this.said(message, true); },
    draft: ({ project_id: id, person, draft, ended }) => { if (this.mine(id) && this.forMe(person)) this.drafted(draft, ended); },
    state: () => { void this.desk.refresh().then(() => this.workChanged()); },
    task: ({ task }) => { const found = taskShape.safeParse(task); if (found.success) this.desk.taskChanged(found.data); void this.workChanged(); },
    task_deleted: () => { void this.desk.refresh().then(() => this.workChanged()); },
    conversations: ({ project_id: id }) => { if (this.mine(id)) void this.desk.refreshContext().then(() => this.screen.redraw()); },
    chat_update: ({ message }) => { if (this.mine(message.project_id) && message.conversation_id === this.conversation) this.cardChanged(message); },
    chat_busy: (event) => { if (this.here(event)) this.setBusy(event.busy); },
    chat_draft: (event) => { if (this.here(event)) { this.parts = withDeltas(this.parts, event.parts); this.drafting({ text: this.writing(), tool: event.tool, pulse: event.pulse }); } },
    chat_step: (event) => { if (this.here(event)) this.stepEnded(event.line, event.ok ? 'ok' : 'failed'); },
    chat_question: (event) => { if (!this.here(event)) return; if (event.question) this.ask(event.question); else this.asking = null; },
    chat_queue: (event) => { if (this.here(event)) void this.read().then((now) => { this.queued = now.queued; this.screen.redraw(); }, () => undefined); },
    chat_returned: (event) => { if (this.here(event) && this.forMe(event.person)) this.talk.returned(event.items.map((item) => item.text)); },
    chat_cleared: ({ project_id: id }) => { if (this.mine(id)) void this.restart(); },
  };

  private on(event: Event) { deliver(this.handlers, event); }

  private forget() {
    this.steps.clear();
    this.cards.clear();
    this.stream.reset();
    this.decided = null;
    this.offered = null;
    this.asking = null;
  }

  private async restart() {
    if (this.thread) return;
    this.forget();
    this.print(['', theme.muted(w().newConversation)]);
    await this.load(0);
  }

  async openThread(task: Task) {
    this.forget();
    this.thread = task;
    this.desk.current = task.id;
    const waits = task.waiting ? waitWord(w().work, task.waiting.kind) || task.waiting.kind : '';
    this.print(['', `${theme.bill('──')} ${theme.heading(task.title)} ${theme.muted(task.id.slice(0, SHORT_ID))}`, ...(waits ? [`${theme.warn('⚑')} ${w().thread.waits(waits)}`, theme.muted(cut(w().thread.answerHint, this.talk.width))] : [])]);
    await this.load(THREAD_LINES);
    if (!this.seen) this.print([theme.muted(`  ${w().thread.empty}`)]);
  }

  private async leaveThread() {
    this.forget();
    this.thread = null;
    this.desk.current = null;
    this.print(['', `${theme.bill('──')} ${theme.heading(w().thread.main)}`]);
    await this.load(BACK_LINES);
  }

  private cardChanged(line: Line) {
    if (this.cards.has(line.id)) { this.cards.set(line.id, line.text); return; }
    if (line.role !== 'proposal' || line.id !== this.offered || !proposalOf(line.text)?.done) return;
    this.offered = null;
    this.flushCards();
    this.print(['', ...proposalOutcome(line.text)]);
  }

  private flushCards() {
    for (const [id, text] of this.cards) this.showCard({ id, role: proposalOf(text) ? 'proposal' : 'action', text });
    this.cards.clear();
  }

  private showCard(line: Pick<Line, 'id' | 'role' | 'text'>) {
    if (line.role === 'proposal' && !proposalOf(line.text)?.done) this.offered = line.id;
    this.print(['', ...otherLine({ ...line, project_id: this.projectId, ts: 0, conversation_id: this.conversation })]);
  }

  async doIt() {
    const id = this.offered;
    if (id === null) { this.print([theme.muted(w().cards.noProposal)]); return; }
    await chat.runProposal(this.projectId, id).catch((e) => this.fail(e));
    this.flushCards();
  }

  private said(line: Line, fresh: boolean) {
    if (fresh && (line.id <= this.seen || line.conversation_id !== this.conversation)) return;
    this.seen = Math.max(this.seen, line.id);
    if (line.role === 'tool') { if (fresh) this.steps.set(line.id, line.text); else this.print([this.step(line.text, 'unknown')]); return; }
    if (line.role === 'agent' || line.role === 'summary') { this.flushSteps(); this.flushCards(); }
    if (CARD_ROLES.includes(line.role)) { if (fresh) this.cards.set(line.id, line.text); else this.showCard(line); return; }
    if (line.role === 'agent' || line.role === 'thinking') this.parts = withoutSettled(this.parts, line.role === 'agent' ? 'text' : 'thinking');
    if (line.role === 'thinking') return;
    if (line.role === 'agent') { this.talk.answered(line.text); this.drafting({ ...this.live, text: this.writing() }); return; }
    if (line.role === 'user') { this.talk.said(line.text); return; }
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
    if (!this.talk.working(busy) || busy) return;
    this.flushSteps();
    this.flushCards();
    this.live = IDLE;
    this.parts = [];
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
    const width = this.talk.width;
    const above = [...this.steps.values()].map((text) => this.step(text, 'open'));
    const unfinished = this.live.text.slice(this.live.text.lastIndexOf('\n') + 1);
    if (this.talk.busy && unfinished.trim()) above.push(theme.muted(cut(unfinished, width)));
    above.push(...this.talk.waiting(this.queued.map((q) => q.text), width));
    for (const text of this.cards.values()) above.push(...otherLine({ id: 0, role: proposalOf(text) ? 'proposal' : 'action', text, project_id: this.projectId, ts: 0, conversation_id: this.conversation }).map((row) => cut(row, width)));
    if (this.talk.busy) above.push(this.status());
    if (this.thread) above.push(theme.muted(cut(`↳ ${w().thread.line(this.thread.title)} · ${w().thread.back}`, width)));
    const button = this.offered !== null && !this.talk.busy ? [`  ${theme.command(`[ ${w().cards.doButton} ]`)} ${theme.muted('Ctrl+Y')}`] : [];
    const short = this.screen.height < SHORT_ROWS;
    const panel = this.desk.work ? taskPanel(this.desk.work, this.desk.forMe, { width, rows: short ? 1 : PANEL_ROWS }, w().work, PAINT) : [];
    const drawn = this.talk.rows([...above, ...button, ...panel.map((row) => row.text)], this.asking !== null);
    const agents = this.desk.work ? agentRows(this.desk.work.running, Date.now(), { width, rows: short ? 1 : AGENT_ROWS }, w().work, PAINT) : [];
    const bar = this.desk.conversation ? [statusBar(this.desk.modeName, this.desk.conversation.mine ? w().modeKey : '', this.desk.across(), width, PAINT)] : [];
    const prompt = drawn.rows.length - above.length - button.length - panel.length;
    this.marks = [...above.map(() => null), ...button.map(() => DO_MARK), ...panel.map((row) => row.task), ...Array.from({ length: prompt }, () => null), ...bar.map(() => null), ...agents.map((row) => row.task)];
    return { ...drawn, rows: [...drawn.rows, ...bar, ...agents.map((row) => row.text)] };
  }

  private async clicked(row: number) {
    const mark = this.marks[row];
    if (!mark) return;
    if (mark === DO_MARK) { await this.doIt(); return; }
    if (mark === this.thread?.id) return;
    if (!this.desk.state.tasks.some((t) => t.id === mark)) await this.desk.refresh();
    const task = this.desk.state.tasks.find((t) => t.id === mark);
    if (task) await this.openThread(task);
  }

  private status(): string {
    const pulse = this.live.pulse;
    const activity = this.asking ? w().activity.waiting : this.live.tool ? this.live.tool : pulse?.thinking ? w().activity.thinking : this.live.text ? w().activity.writing : w().activity.thinking;
    return this.talk.status({ activity, model: this.desk.model, tokens: pulse?.tokens ?? 0, context: this.desk.context, queued: this.queued.length });
  }

  key(key: Key) { return this.talk.key(key, (name) => this.named(name)); }

  private async named(name: Extract<Key, { kind: 'key' }>['name']) {
    if (name === 'enter') return this.submit();
    if (name === 'tab') return this.tab();
    if (name === 'backtab') return this.desk.switchMode().then((lines) => this.print(lines));
    if (name === 'escape') return this.escape();
    if (name === 'doIt') return this.doIt();
    if (name === 'interrupt') return this.composer.text ? this.composer.set('') : this.asking ? this.escape() : this.talk.busy ? this.stop() : this.quit();
    if (name === 'eof') return this.composer.text ? undefined : this.quit();
    if (name === 'redraw') return this.screen.clear();
    this.composer.edit(name);
    return undefined;
  }

  private async escape() {
    if (this.asking) { const { question } = this.asking; this.asking = null; await chat.dismiss(this.projectId, question.id, this.inThread).then(() => this.print([theme.muted(w().questionAside)]), (e) => this.fail(e)); return; }
    if (this.thread) { await this.leaveThread(); return; }
    await this.stop();
  }

  private async stop() {
    if (this.talk.busy) await chat.stop(this.projectId, this.inThread).catch((e) => this.fail(e));
  }

  private async send(text: string, now: boolean) {
    const { thread } = this;
    if (!thread) { await chat.send(this.projectId, text, now); return; }
    const talked = await chat.talk(thread.id, text);
    if (talked.to === 'agent') { this.talk.said(text); this.print([theme.muted(`  ${w().thread.toAgent}`)]); return; }
    if (talked.conversation_id && talked.conversation_id !== this.conversation) { this.conversation = talked.conversation_id; await this.catchUp(); }
  }

  private async tab() {
    const text = this.composer.text;
    if (text.startsWith('/')) { this.talk.completed(complete(text, this.desk.known())); return; }
    if (!this.talk.busy) return;
    if (text.trim()) { this.composer.take(); await this.send(text.trim(), true).catch((e) => { this.composer.putBack(text); this.fail(e); }); return; }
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
    const said = parsed.kind === 'other' ? this.desk.sharedSay(parsed.name, parsed.args) ?? text : text;
    await this.send(said, false).catch((e) => { this.composer.putBack(text); this.fail(e); });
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
    await chat.answer(this.projectId, asking.question.id, asking.answers, this.inThread).catch((e) => this.fail(e));
  }

}
