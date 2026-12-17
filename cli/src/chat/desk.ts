import { execFileSync } from 'node:child_process';
import { messagesIn } from '../../../server/src/platform/i18n.js';
import { theme } from '../lib/output.js';
import { acrossProjects, concerns } from '../../../server/src/people/forMe.shared.js';
import { LEAD_MODES, type LeadMode } from '../../../server/src/platform/leadModes.shared.js';
import { chat, models, projectState, runCommand, state, type ModelOption, type Project, type ProjectState, type State, type Task } from './client.js';
import type { ChatSession } from './session.js';
import { SLASH, taskArgs, type Known, type SlashName } from './slash.js';
import { language, w } from './words.js';
import { serverUrl } from '../lib/env.js';
import { shortCount } from './status.js';

const INDENT = '  ';
const BOARD_TITLES = 3;
const BOARD_ORDER = ['running', 'ready', 'review', 'blocked', 'backlog', 'done'];
const OSC_COPY = (text: string) => `\u001b]52;c;${Buffer.from(text).toString('base64')}\u0007`;
const COPIERS: Partial<Record<NodeJS.Platform, [string, string[]]>> = { darwin: ['pbcopy', []], linux: ['xclip', ['-selection', 'clipboard']] };

const statusWord = (status: string): string => { const names: Record<string, string> = messagesIn(language()).statusNames; return names[status] ?? status; };

const REPORT_ROOM = 100;
const filled = (value: unknown) => value !== null && value !== undefined && value !== '' && value !== 0 && !(Array.isArray(value) && !value.length);
function reportLines(report: unknown): string[] {
  if (typeof report === 'string') return report.split('\n');
  if (!report || typeof report !== 'object') return [];
  return Object.entries(report).filter(([, value]) => filled(value)).map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`.slice(0, REPORT_ROOM));
}

interface Setting { key: string; value: string; description: string }

export interface HelpWords<N extends string> { args: Record<N, string>; about: Record<N, string>; keys: { keys: string; what: string }[]; other: string }
export function helpLines<N extends string>(names: readonly N[], words: HelpWords<N>): string[] {
  const width = Math.max(...names.map((s) => `/${s} ${words.args[s]}`.length));
  return ['', theme.heading(w().help.title), ...names.map((s) => `${INDENT}${theme.command(`/${s} ${words.args[s]}`.padEnd(width))}  ${words.about[s]}`), '', theme.heading(w().help.keysTitle), ...words.keys.map(({ keys, what }) => `${INDENT}${theme.command(keys.padEnd(width))}  ${what}`), theme.muted(`${INDENT}${words.other}`)];
}

export function copyText(text: string): string[] {
  if (!text) return [theme.muted(w().nothingToCopy)];
  const copier = COPIERS[process.platform];
  const local = copier ? (() => { try { execFileSync(copier[0], copier[1], { input: text, stdio: ['pipe', 'ignore', 'ignore'] }); return true; } catch { return false; } })() : false;
  if (!local) process.stdout.write(OSC_COPY(text));
  return [theme.muted(`${INDENT}${w().copied(text.length, shortCount(text.length))}`)];
}

export class Desk {
  state: State;
  models: ModelOption[] = [];
  context: number | null = null;
  current: string | null = null;
  person: string | null = null;
  work: ProjectState | null = null;
  conversation: { id: string; mode: LeadMode; mine: boolean } | null = null;
  private fetching: Promise<void> | null = null;
  private stale = false;

  constructor(public project: Project, first: State) { this.state = first; }

  async refresh() { this.state = await state(); this.project = this.state.projects.find((p) => p.id === this.project.id) ?? this.project; }
  async loadModels() { this.models = await models().catch(() => []); }
  async refreshContext() {
    const listed = await chat.conversations(this.project.id).catch(() => null);
    const open = listed?.list.find((c) => c.id === listed.current);
    this.context = open?.context?.percentage ?? null;
    this.conversation = open ? { id: open.id, mode: LEAD_MODES.find((m) => m === open.mode) ?? 'read', mine: open.mine } : null;
  }

  refreshWork(): Promise<void> {
    if (this.fetching) { this.stale = true; return this.fetching; }
    const load = async () => {
      do {
        this.stale = false;
        this.work = await projectState(this.project.id).catch(() => this.work);
      } while (this.stale);
    };
    this.fetching = load().finally(() => { this.fetching = null; });
    return this.fetching;
  }

  taskChanged(task: Task) {
    const others = this.state.tasks.filter((t) => t.id !== task.id);
    this.state = { ...this.state, tasks: [...others, task] };
  }

  forMe = (id: string): boolean => {
    const task = this.state.tasks.find((t) => t.id === id);
    return !task || concerns({ waiting: task.waiting, author: task.author }, this.person, 'mine');
  };

  across(): string[] {
    const { total } = acrossProjects(this.state.tasks, this.person);
    const words = w().across;
    return [total.running ? words.running(total.running) : '', total.waiting ? words.waiting(total.waiting) : '', total.stuck ? words.stuck(total.stuck) : ''].filter(Boolean);
  }

  get modeName(): string { return w().modes[this.conversation?.mode ?? 'read']; }

  async switchMode(wanted?: LeadMode): Promise<string[]> {
    await this.refreshContext();
    const open = this.conversation;
    if (!open) return [];
    if (!open.mine) return [theme.warn(w().modeNotYours)];
    const next = wanted ?? LEAD_MODES[(LEAD_MODES.indexOf(open.mode) + 1) % LEAD_MODES.length] ?? 'read';
    await chat.setMode(open.id, next);
    this.conversation = { ...open, mode: next };
    return [theme.muted(`${INDENT}${w().modeSet(w().modes[next])}`)];
  }

  private modePick(args: string): Promise<string[]> {
    const word = args.trim().toLowerCase();
    const names: Record<string, LeadMode> = { discuss: 'read', plan: 'ask', do: 'auto' };
    const named = LEAD_MODES.find((m) => m === word || w().modes[m].toLowerCase() === word) ?? names[word];
    return this.switchMode(named);
  }

  get model(): string {
    const chosen = this.state.chat_model;
    const found = chosen ? this.models.find((m) => m.id === chosen) : this.models.find((m) => m.standard);
    return found?.name ?? (chosen || w().modelDefault);
  }

  tasks(): Task[] { return this.state.tasks.filter((t) => t.project_id === this.project.id && !t.archived); }
  waiting(): Task[] { return this.tasks().filter((t) => t.waiting !== null && t.waiting !== undefined); }
  running(): number { return this.tasks().filter((t) => t.status === 'running').length; }
  known(): Known { return { tasks: this.tasks().map((t) => t.id), models: this.models.map((m) => m.id) }; }

  async slash(name: SlashName, args: string, session: ChatSession) {
    const run: Record<SlashName, () => Promise<string[]> | string[]> = {
      help: () => this.help(),
      tasks: () => this.taskList(),
      task: () => this.task(args),
      board: () => this.board(),
      approve: () => this.approve(args),
      return: () => this.giveBack(args),
      new: async () => { await chat.clear(this.project.id); return []; },
      mode: () => this.modePick(args),
      model: () => this.modelPick(args),
      settings: () => this.settings(args),
      status: () => this.status(session),
      copy: () => copyText(session.lastAnswer),
      quit: () => { session.quit(); return []; },
    };
    session.print(await run[name]());
  }

  private help(): string[] {
    return helpLines(SLASH, w().help);
  }

  private statusName(task: Task): string { return statusWord(task.status); }
  private taskRow(task: Task): string {
    return `${INDENT}${theme.muted(task.id)}  ${task.title}  ${theme.muted(this.statusName(task))}${task.waiting ? ` ${theme.warn('⚑')}` : ''}`;
  }

  private async taskList(): Promise<string[]> {
    await this.refresh();
    const open = this.tasks().filter((t) => t.status !== 'done');
    return open.length ? ['', ...open.map((t) => this.taskRow(t))] : [theme.muted(w().noTasks)];
  }

  private async board(): Promise<string[]> {
    await this.refresh();
    const tasks = this.tasks();
    return ['', ...BOARD_ORDER.flatMap((status) => {
      const here = tasks.filter((t) => t.status === status);
      if (!here.length) return [];
      return [`${theme.heading(statusWord(status))} ${theme.muted(String(here.length))}`, ...here.slice(0, BOARD_TITLES).map((t) => `${INDENT}${theme.muted(t.id)}  ${t.title}`), ...(here.length > BOARD_TITLES ? [theme.muted(`${INDENT}${w().more(here.length - BOARD_TITLES)}`)] : [])];
    })];
  }

  private pickTask(args: string): { task: Task | null; rest: string } {
    const tasks = this.tasks();
    const { id, rest } = taskArgs(args, tasks.map((t) => t.id));
    const chosen = id ?? this.current ?? (this.waiting().length === 1 ? this.waiting()[0]?.id ?? null : null);
    return { task: tasks.find((t) => t.id === chosen) ?? null, rest };
  }

  private async task(args: string): Promise<string[]> {
    await this.refresh();
    const { task } = this.pickTask(args);
    if (!task) return [theme.warn(w().needTask('/task'))];
    this.current = task.id;
    const report = await runCommand<unknown>('task.report', { id: task.id }).catch(() => null);
    const said = reportLines(report);
    return ['', `${theme.heading(task.title)} ${theme.muted(task.id)}`, `${INDENT}${this.statusName(task)}${task.waiting ? ` · ${theme.warn(w().waitsForYou)}` : ''}${task.ahead?.length ? theme.muted(` · ${task.ahead.map((s) => s.name).join(' → ')}`) : ''}`, ...said.map((line) => theme.muted(`${INDENT}${line}`)), theme.muted(w().taskNext)];
  }

  private async approve(args: string): Promise<string[]> {
    await this.refresh();
    const { task } = this.pickTask(args);
    if (!task) return [theme.warn(w().needTask('/approve'))];
    await runCommand('task.approve', { id: task.id });
    return [theme.success(`${INDENT}✓ ${w().approved(task.title)}`)];
  }

  private async giveBack(args: string): Promise<string[]> {
    await this.refresh();
    const { task, rest } = this.pickTask(args);
    if (!task) return [theme.warn(w().needTask('/return'))];
    if (!rest) return [theme.warn(w().needNote)];
    await runCommand('task.reject', { id: task.id, comment: rest });
    return [theme.success(`${INDENT}↩ ${w().returnedTask(task.title)}`)];
  }

  private async modelPick(args: string): Promise<string[]> {
    await this.loadModels();
    const wanted = args.trim();
    if (!wanted) {
      const room = Math.max(...this.models.map((m) => m.id.length));
      return ['', theme.heading(w().modelsTitle), ...this.models.map((m) => `${INDENT}${(m.standard ? !this.state.chat_model : this.state.chat_model === m.id) ? theme.success('●') : ' '} ${theme.command(m.id.padEnd(room))}  ${m.name}${m.description ? theme.muted(` — ${m.description}`) : ''}`), theme.muted(w().modelHint)];
    }
    const found = this.models.find((m) => m.id === wanted || m.name.toLowerCase() === wanted.toLowerCase());
    if (!found) return [theme.warn(w().noModel(wanted))];
    await runCommand('settings.set', { chat_model: found.standard ? '' : found.id });
    await this.refresh();
    return [theme.success(`${INDENT}✓ ${w().modelSet(found.name)}`)];
  }

  private async settings(args: string): Promise<string[]> {
    const [key, ...value] = args.split(/\s+/).filter(Boolean);
    if (key && value.length) {
      await runCommand('config.set', { key, value: value.join(' ') });
      return [theme.success(`${INDENT}✓ ${key} = ${value.join(' ')}`)];
    }
    const list = await runCommand<Setting[]>('config.get', key ? { key } : {});
    return ['', ...list.flatMap((s) => [`${INDENT}${theme.command(s.key)} = ${s.value || theme.muted('—')}`, ...(key ? [theme.muted(`${INDENT}${INDENT}${s.description}`)] : [])]), theme.muted(w().settingsHint)];
  }

  private async status(session: ChatSession): Promise<string[]> {
    await Promise.all([this.refresh(), this.refreshContext()]);
    const facts: [string, string][] = [
      [w().facts.server, serverUrl()],
      [w().facts.project, `${this.project.name} · ${this.project.repo_path}`],
      [w().facts.model, this.model],
      [w().facts.lead, session.isBusy ? w().facts.working : w().facts.idle],
      [w().facts.context, this.context === null ? '—' : `${this.context}%`],
      [w().facts.tasks, w().slots(this.waiting().length, this.running(), this.project.slots)],
    ];
    const width = Math.max(...facts.map(([k]) => k.length));
    return ['', ...facts.map(([k, v]) => `${INDENT}${theme.muted(k.padEnd(width))}  ${v}`)];
  }

}
