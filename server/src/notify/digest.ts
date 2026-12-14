import { z } from 'zod';
import { askModelSpent } from '../agents/ask.js';
import { connectionFor } from '../agents/connections.js';
import { endRunRow, everyMemory, listTasks, newId, notifyStore, NOTHING_SPENT, openImprovements, RUN_KIND, startRunRow, taskReport, getProject, type Task } from '../db.js';
import { CommandError, define, personOf, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { DAY_MS, HOUR_MS, MINUTE_MS } from '../platform/units.js';
import { raise, settle } from '../people/attention.js';
import { everyone, notifySettingsOf, personKey } from '../people/notifySettings.js';
import { minuteOfDay, sounds, wants, type NotifySettings } from '../people/notify.shared.js';
import { waitingOf } from '../people/waiting.js';
import { serviceRun } from '../settings/config.js';
import { chatTo } from './chatDelivery.js';
import { finishedWithin, stuckWithin, tokensAgainst } from './facts.js';
import { waitsConfirmation } from '../knowledge/pageSource.shared.js';
import { waitingCount, type Digest, type Stuck, type TaskRef, type Waiting, type WaitingPage } from './report.shared.js';

const LISTED = 8;
const WHY_CHARS = 200;
const MAX_SLEEP_MS = HOUR_MS;
const DIGEST_AUTHOR = 'Daily digest';
const RUNTIME = 'claude-code';
const NUMBER = /\d[\d\s.,]*/g;


const addressedTo = (task: Task, person: string) => { const w = waitingOf(task); return w && (!w.people.length || w.people.includes(person)) ? w : null; };
function waitingFor(person: string): Waiting[] {
  return listTasks().filter((t) => !t.archived && t.kind !== 'story').flatMap((t) => {
    const w = addressedTo(t, person);
    if (!w) return [];
    const { held, work } = taskReport(t);
    const why = (held?.text ?? work?.summary ?? '').replace(/\s+/g, ' ').trim().slice(0, WHY_CHARS);
    return [{ id: t.id, project_id: t.project_id, project: getProject(t.project_id)?.name ?? '', title: t.title, kind: w.kind, why, since: t.updated }];
  }).sort((a, b) => a.since - b.since);
}

const knowledgeWaiting = (): WaitingPage[] => everyMemory().filter(waitsConfirmation).map((page) => ({ id: page.id, project_id: page.project_id, project: getProject(page.project_id)?.name ?? '', title: page.title, since: page.updated })).sort((a, b) => a.since - b.since);

function lastOfEach(stuck: Stuck[]): Stuck[] {
  const by = new Map<string, Stuck>();
  for (const s of stuck) if (!by.has(s.id)) by.set(s.id, s);
  return [...by.values()];
}

export function digestOf(person: string, until = Date.now()): Digest {
  const w = { since: until - DAY_MS, until };
  const before = { since: until - 2 * DAY_MS, until: until - DAY_MS };
  const waiting = waitingFor(person);
  const spend = tokensAgainst(w, before);
  return {
    person, since: w.since, until,
    finished: finishedWithin(w),
    waiting: waiting.filter((x) => x.kind !== 'question'),
    questions: waiting.filter((x) => x.kind === 'question'),
    knowledge: knowledgeWaiting(),
    stuck: lastOfEach(stuckWithin(w)),
    spend, tokens: spend.reduce((sum, p) => sum + p.tokens, 0), tokens_before: spend.reduce((sum, p) => sum + p.before, 0),
    improvements_open: openImprovements(),
    lead: '',
  };
}

const factsForModel = (d: Digest) => ({
  finished: d.finished.map((f) => ({ title: f.title, project: f.project, merged: f.merged })),
  waiting: d.waiting.map((x) => ({ title: x.title, waits: x.kind })),
  questions: d.questions.map((x) => ({ title: x.title, asked: x.why })),
  knowledge_to_confirm: d.knowledge.map((x) => ({ title: x.title, project: x.project })),
  stuck: d.stuck.map((s) => ({ title: s.title, how: s.how, why: s.why })),
  tokens: d.tokens, tokens_day_before: d.tokens_before,
  by_project: d.spend.map((p) => ({ project: p.project, tokens: p.tokens, day_before: p.before })),
  improvements_open: d.improvements_open,
});

export function grounded(lead: string, facts: unknown): boolean {
  const known = new Set((JSON.stringify(facts).match(NUMBER) ?? []).map((n) => n.replace(/\D/g, '')));
  return (lead.match(NUMBER) ?? []).every((n) => known.has(n.replace(/\D/g, '')));
}

async function leadOf(d: Digest): Promise<string> {
  const facts = factsForModel(d);
  const role = serviceRun('digest');
  const runId = newId();
  startRunRow({ id: runId, kind: RUN_KIND.digest, projectId: '', agent: DIGEST_AUTHOR, runtime: RUNTIME, model: role.model, connectionId: connectionFor({ runtime: RUNTIME, connection_id: role.connectionId })?.id ?? null, person: d.person });
  let spent = NOTHING_SPENT;
  let model = role.model;
  let ok = false;
  try {
    const said = await askModelSpent({ system: m().digestLeadSystem, prompt: JSON.stringify(facts), model: role.model || undefined, connectionId: role.connectionId });
    spent = said.spent;
    model = said.model;
    const lead = said.text.trim();
    ok = grounded(lead, facts);
    return ok ? lead : '';
  } catch (e) {
    console.error('duckdock digest lead failed:', e instanceof Error ? e.message : String(e));
    return '';
  } finally { endRunRow(runId, ok ? 'ok' : 'error', spent, model); }
}

const line = (ref: TaskRef, tail: string) => `• ${ref.title}${ref.project ? ` (${ref.project})` : ''}${tail ? ` — ${tail}` : ''}`;
function section(title: string, rows: string[]): string[] {
  return rows.length ? [title, ...rows.slice(0, LISTED), ...(rows.length > LISTED ? [m().digestMore(rows.length - LISTED)] : []), ''] : [];
}

export function digestText(d: Digest): string {
  const words = m();
  return [
    ...(d.lead ? [d.lead, ''] : []),
    ...section(words.digestFinished(d.finished.length), d.finished.map((f) => line(f, f.merged ? words.digestMerged : ''))),
    ...section(words.digestWaiting(d.waiting.length), d.waiting.map((x) => line(x, words.waitKinds[x.kind]))),
    ...section(words.digestQuestions(d.questions.length), d.questions.map((x) => line(x, x.why))),
    ...section(words.digestKnowledge(d.knowledge.length), d.knowledge.map((x) => line(x, ''))),
    ...section(words.digestStuck(d.stuck.length), d.stuck.map((s) => line(s, `${words.stuckHow[s.how]}${s.why ? `: ${s.why}` : ''}`))),
    words.digestTokens(d.tokens, d.tokens_before),
    ...d.spend.slice(0, LISTED).map((p) => `• ${p.project}: ${words.digestTokensLine(p.tokens, p.before)}`),
    ...(d.improvements_open ? ['', words.digestImprovements(d.improvements_open)] : []),
  ].join('\n').trim();
}

export const digestBrief = (d: Digest): string => m().digestBrief(d.finished.length, waitingCount(d), d.stuck.length);

export async function deliverDigest(person: string, now = Date.now()): Promise<Digest> {
  const settings = notifySettingsOf(person);
  const digest = digestOf(person, now);
  if (settings.digest.lead) digest.lead = await leadOf(digest);
  notifyStore.save(person, { digest_sent: now });
  const subject = `digest:${person}`;
  settle(subject);
  if (wants(settings, 'digest', 'inbox') || wants(settings, 'digest', 'desktop')) raise({ project_id: '', subject, kind: 'digest', title: m().digestFor(now), text: digest.lead || digestBrief(digest), people: [person] });
  if (sounds(settings, 'digest', 'chat', new Date(now))) await chatTo(person, `${m().digestTitle}\n\n${digestText(digest)}`);
  return digest;
}

function dueToday(settings: NotifySettings, now: number): number | null {
  const minute = minuteOfDay(settings.digest.at);
  if (!settings.digest.on || minute === null) return null;
  return new Date(now).setHours(0, 0, 0, 0) + minute * MINUTE_MS;
}

const started = Date.now();
function plan(person: string, now: number): { due: boolean; next: number | null } {
  const at = dueToday(notifySettingsOf(person), now);
  if (at === null) return { due: false, next: null };
  const row = notifyStore.of(person);
  const last = row?.digest_sent ?? row?.updated ?? started;
  if (at <= now && last < at) return { due: true, next: at + DAY_MS };
  return { due: false, next: at > now ? at : at + DAY_MS };
}

let timer: ReturnType<typeof setTimeout> | undefined;
export function watchDigests(now = Date.now()): Promise<void> {
  clearTimeout(timer);
  const sending: Promise<unknown>[] = [];
  const next: number[] = [];
  for (const person of everyone()) {
    const { due, next: at } = plan(person, now);
    if (due) sending.push(deliverDigest(person, now).catch((e: unknown) => console.error(`digest ${person}: ${e instanceof Error ? e.message : String(e)}`)));
    if (at !== null) next.push(at);
  }
  timer = setTimeout(() => { void watchDigests(); }, Math.min(MAX_SLEEP_MS, Math.max(0, Math.min(...next, now + MAX_SLEEP_MS) - now)));
  timer.unref();
  return Promise.all(sending).then(() => undefined);
}
export const rescheduleDigests = () => { void watchDigests(); };

const personFor = (actor: Actor): string => {
  if (actor.kind === 'agent') throw new CommandError('forbidden', m().notifyOwn);
  return personKey(personOf(actor));
};

export const digestToday = define({
  name: 'digest.today',
  effect: 'read',
  description: 'The daily digest of the person DuckDock talks to, built now from what DuckDock recorded over the last 24 hours: tasks finished and merged, tasks that wait for this person (with their ids), questions agents asked them, work that got stuck, returned or failed and why, tokens spent by project and kind of run against the 24 hours before, and open improvement proposals. Use it to answer "what happened today" or "what waits for me".',
  input: z.object({}),
  run: (_input, actor) => digestOf(personFor(actor)),
});

export const digestSend = define({
  name: 'digest.send',
  effect: 'write',
  description: 'Deliver the daily digest to the person now, through the channels they chose for the digest (the inbox, a desktop notification, their chat), with the short opening paragraph when they turned it on. Answers the digest that was sent.',
  input: z.object({}),
  run: (_input, actor) => deliverDigest(personFor(actor)),
});
