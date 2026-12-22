import { z } from 'zod';
import {
  addEvent, createAsk, createPermissionRule, getAsk, getTask, inputAdded, movedBy, noteReport, openAsks, openAsksOfConversation, openAsksOfSession, openAsksOfTask, setAsk, setTask,
  type Ask, type AskChoice, type Asker, type PermissionRule, type RuleScope,
} from '../db.js';
import { announce } from '../platform/bus.js';
import { CommandError, isPerson, mayManage, personOf, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { announce as signal, queueChanged, when } from '../platform/lifecycle.js';
import { readJson } from '../platform/stored.js';
import { mode } from '../people/people.ee.js';
import { raise, settle as settleNotice } from '../people/attention.js';
import { askKindNamed } from './askKinds.js';

export const LOCAL_PERSON = 'local';
export const personKey = (id: string | null | undefined): string => id || LOCAL_PERSON;
const patternList = z.array(z.string());
const choiceList = z.array(z.string());
const PAUSE = 'pause';
const HOST = 'host';
const REMEMBERING: AskChoice[] = ['project', 'always'];

export interface AskFor {
  kind: string; asker: Asker; subject: string; tool?: string; input?: Record<string, unknown>; risk: string; why?: string; place: string;
  project_id: string; task_id?: string | null; run_id?: string | null; session_id?: string | null; conversation_id?: string | null; agent: string; person?: string | null;
  patterns: string[] | null;
  cause_rule_id?: string | null;
  options?: AskChoice[];
}

function optionsFor(asker: Asker, kind: string, patterns: string[] | null): AskChoice[] {
  if (kind === PAUSE) return ['once', 'refuse', 'stop'];
  const remembered: AskChoice[] = patterns?.length ? REMEMBERING : [];
  if (asker === 'task') return kind === HOST ? ['task', ...remembered, 'refuse'] : ['once', 'task', ...remembered, 'refuse'];
  return ['once', 'session', ...remembered, 'refuse'];
}

const sameTarget = (ask: Ask, f: AskFor) => ask.kind === f.kind && ask.subject === f.subject && ask.asker === f.asker;
function openFor(f: AskFor): Ask[] {
  if (f.task_id) return openAsksOfTask(f.task_id);
  if (f.session_id) return openAsksOfSession(f.session_id);
  return f.conversation_id ? openAsksOfConversation(f.conversation_id) : [];
}

export function openAsk(f: AskFor): Ask {
  const already = openFor(f).find((ask) => sameTarget(ask, f));
  if (already) return already;
  const ask = createAsk({
    kind: f.kind, asker: f.asker, subject: f.subject, tool: f.tool ?? '', input: JSON.stringify(f.input ?? {}), patterns: JSON.stringify(f.patterns ?? []),
    options: JSON.stringify(f.options ?? optionsFor(f.asker, f.kind, f.patterns)), risk: f.risk, why: f.why ?? '', place: f.place, project_id: f.project_id,
    task_id: f.task_id ?? null, run_id: f.run_id ?? null, session_id: f.session_id ?? null, conversation_id: f.conversation_id ?? null, agent: f.agent, person: f.person ?? null, cause_rule_id: f.cause_rule_id ?? null,
  });
  announce({ type: 'asks', project_id: ask.project_id });
  return ask;
}

export function noteUnasked(f: AskFor, rule: PermissionRule): Ask {
  const ask = createAsk({
    kind: f.kind, asker: f.asker, subject: f.subject, tool: f.tool ?? '', input: JSON.stringify(f.input ?? {}), patterns: '[]', options: '[]', risk: f.risk, why: '', place: f.place, project_id: f.project_id,
    task_id: f.task_id ?? null, run_id: f.run_id ?? null, session_id: f.session_id ?? null, conversation_id: f.conversation_id ?? null, agent: f.agent, person: f.person ?? null, cause_rule_id: rule.id,
  });
  setAsk(ask.id, { status: 'unasked', answered_at: ask.asked_at, rule_id: rule.id });
  if (f.task_id) addEvent(f.task_id, 'system', 'dock', m().ask.ranUnasked(f.kind, seenOf(f.input ?? {}, f.subject), m().ask.because.sets[rule.template] ?? (rule.template || rule.by)), { runId: f.run_id ?? null, detail: JSON.stringify({ unasked: ask.id }) });
  announce({ type: 'asks', project_id: ask.project_id });
  return getAsk(ask.id) ?? ask;
}
const seenOf = (input: Record<string, unknown>, subject: string): string => { const said = input.url ?? input.query; return typeof said === 'string' && said ? said : subject; };

export const optionsOf = (ask: Ask): string[] => readJson(ask.options, choiceList, []);
export const patternsOf = (ask: Ask): string[] => readJson(ask.patterns, patternList, []);

function scopeOf(ask: Ask, choice: AskChoice, actor: Actor): { scope: RuleScope; id: string } | null {
  switch (choice) {
    case 'once': return ask.task_id ? { scope: 'task', id: ask.task_id } : { scope: 'session', id: ask.session_id ?? ask.conversation_id ?? '' };
    case 'task': return ask.task_id ? { scope: 'task', id: ask.task_id } : null;
    case 'session': return { scope: 'session', id: ask.session_id ?? ask.conversation_id ?? '' };
    case 'project': return { scope: 'project', id: ask.project_id };
    case 'always': return { scope: 'person', id: personKey(personOf(actor)?.id) };
    case 'refuse': return ask.kind === HOST && ask.task_id ? { scope: 'task', id: ask.task_id } : null;
    case 'stop': return null;
    default: { const never: never = choice; return never; }
  }
}

function rulesFrom(ask: Ask, choice: AskChoice, actor: Actor, by: string): PermissionRule[] {
  const scope = scopeOf(ask, choice, actor);
  if (!scope?.id || ask.kind === PAUSE || askKindNamed(ask.kind)?.answered) return [];
  const once = choice === 'once';
  const patterns = once || choice === 'refuse' ? [ask.subject] : patternsOf(ask).length ? patternsOf(ask) : [ask.subject];
  return patterns.map((pattern) => createPermissionRule({
    kind: ask.kind, pattern, match: '', effect: choice === 'refuse' ? 'deny' : 'allow', place: 'any', scope: scope.scope, scope_id: scope.id, origin: 'answer', template: '',
    category: '', risk: choice === 'refuse' ? m().ask.refused(ask.subject) : '', remember: 1, once: once ? 1 : 0, note: '', by, ask_id: ask.id,
  }));
}

function mayAnswer(ask: Ask, choice: AskChoice, actor: Actor): void {
  if (!isPerson(actor)) throw new CommandError('forbidden', m().ask.onlyPerson);
  if (ask.status !== 'open') throw new CommandError('conflict', m().ask.notOpen);
  if (!optionsOf(ask).includes(choice)) throw new CommandError('invalid', m().ask.badChoice(choice));
  if (mode() === 'local') return;
  const person = personOf(actor);
  if (choice === 'project' && !mayManage(actor)) throw new CommandError('forbidden', m().ask.projectNeedsManage);
  if (ask.person && person?.id !== ask.person && !mayManage(actor)) throw new CommandError('forbidden', m().ask.notYours);
}

export function toldOf(ask: Ask, choice: AskChoice, note: string): string {
  if (ask.kind === PAUSE) return choice === 'once' ? m().denialsContinue : choice === 'refuse' ? m().denialsReturned(note) : m().denialsStopped;
  if (choice === 'refuse') return note ? m().ask.refusedWith(ask.subject, note) : m().ask.refused(ask.subject);
  return m().ask.allowed(ask.subject, m().ask.choices[choice]);
}

interface Answerer { by: string; person: boolean }

function resumeTask(ask: Ask, choice: AskChoice, told: string, { by, person }: Answerer): void {
  const task = ask.task_id ? getTask(ask.task_id) : undefined;
  if (!task) return;
  addEvent(task.id, 'user', by, told);
  const pending = inputAdded(task.id, told);
  if (choice === 'stop') {
    noteReport(task.id, { held: null });
    movedBy(task.id, { by, why: m().whyStopped, person }, () => setTask(task.id, { status: 'blocked', activity: '' }));
    return;
  }
  if (openAsksOfTask(task.id).length) { setTask(task.id, { pending_input: pending }); return; }
  noteReport(task.id, { held: null });
  movedBy(task.id, { by, why: m().whyMessage, person }, () => setTask(task.id, { status: 'ready', pending_input: pending }));
  queueChanged();
}

function settleSiblings(ask: Ask, rules: PermissionRule[], choice: AskChoice, answerer: Answerer): void {
  const kind = askKindNamed(ask.kind);
  if (!kind || !rules.length || !REMEMBERING.includes(choice)) return;
  const siblings = openAsks().filter((one) => one.id !== ask.id && one.kind === ask.kind && one.project_id === ask.project_id);
  for (const one of siblings) {
    if (!kind.covers(rules, one.subject, { folder: one.place, boxed: true })) continue;
    settle(one, choice, '', answerer, rules[0]?.id ?? null);
  }
}

const noticeOf = (ask: Pick<Ask, 'id'>) => `ask:${ask.id}`;
const raiseAsk = (ask: Ask) => raise({ project_id: ask.project_id, subject: noticeOf(ask), kind: 'permission', title: m().ask.noticeTitle(ask.agent || m().chatAgentName), text: ask.subject, people: ask.person ? [ask.person] : [] });
export function parkAsk(ask: Ask): void {
  if (ask.asker === 'task' || getAsk(ask.id)?.status !== 'open') return;
  raiseAsk(ask);
}

interface Holder { taskId: string; done: (ask: Ask | null) => void }
const holders = new Map<string, Holder>();
export function holdForAnswer(ask: Ask, ms: number, signal: AbortSignal): Promise<Ask | null> {
  if (signal.aborted || ask.status !== 'open') return Promise.resolve(null);
  raiseAsk(ask);
  return new Promise((resolve) => {
    const done = (answered: Ask | null) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', gaveUp);
      holders.delete(ask.id);
      if (!answered) settleNotice(noticeOf(ask));
      resolve(answered);
    };
    const gaveUp = () => done(null);
    const timer = setTimeout(gaveUp, ms);
    signal.addEventListener('abort', gaveUp, { once: true });
    holders.set(ask.id, { taskId: ask.task_id ?? '', done });
  });
}

function handOver(ask: Ask, choice: AskChoice, told: string, answerer: Answerer): boolean {
  const holder = holders.get(ask.id);
  const answered = getAsk(ask.id);
  if (!holder || !answered || choice === 'stop' || !ask.task_id) return false;
  addEvent(ask.task_id, 'user', answerer.by, told);
  holder.done(answered);
  return true;
}

function settle(ask: Ask, choice: AskChoice, note: string, answerer: Answerer, ruleId: string | null): void {
  settleNotice(noticeOf(ask));
  setAsk(ask.id, { status: 'answered', choice, note, answered_by: answerer.by, answered_at: Date.now(), rule_id: ruleId });
  const told = toldOf(ask, choice, note);
  if (ask.asker === 'task' && !handOver(ask, choice, told, answerer)) resumeTask(ask, choice, told, answerer);
  announce({ type: 'asks', project_id: ask.project_id });
  signal('askAnswered', { askId: ask.id });
}

export function answerAsk(id: string, choice: AskChoice, note: string, actor: Actor): Ask {
  const ask = getAsk(id);
  if (!ask) throw new CommandError('not_found', m().ask.notFound);
  mayAnswer(ask, choice, actor);
  if (ask.kind === PAUSE && choice === 'refuse' && !note) throw new CommandError('invalid', m().denialsNoteRequired);
  const by = personOf(actor)?.name ?? m().operator;
  askKindNamed(ask.kind)?.answered?.(ask, choice, actor);
  const rules = rulesFrom(ask, choice, actor, by);
  const answerer = { by, person: isPerson(actor) };
  settle(ask, choice, note, answerer, rules[0]?.id ?? null);
  settleSiblings(ask, rules, choice, answerer);
  return getAsk(id) ?? ask;
}

function withdrawAsks(asks: Ask[]): void {
  for (const ask of asks) {
    settleNotice(noticeOf(ask));
    setAsk(ask.id, { status: 'withdrawn', answered_at: Date.now() });
    if (ask.task_id) addEvent(ask.task_id, 'system', 'dock', m().ask.closedUnanswered(ask.subject));
    announce({ type: 'asks', project_id: ask.project_id });
    signal('askAnswered', { askId: ask.id });
  }
}

const WAITS_FOR_ANSWER = 'review';
when('runOver', ({ taskId, how }) => {
  for (const holder of [...holders.values()]) if (holder.taskId === taskId) holder.done(null);
  if (how !== 'done') withdrawAsks(openAsksOfTask(taskId));
});
when('taskMoved', ({ taskId, to }) => { if (to !== WAITS_FOR_ANSWER) withdrawAsks(openAsksOfTask(taskId)); });
