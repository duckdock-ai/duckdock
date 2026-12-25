import { z } from 'zod';
import type { ToolApp } from '../../mcpApps.shared.js';
import type { Effort } from '../../../platform/effort.shared.js';
import { m } from '../../../platform/i18n.js';
import { MALFORMED_CALL, RESULT_OUTPUT_CHARS, RESULT_TEXT_CHARS, summarize, type AfterVerdict, type AgentEvent, type AgentEventOf, type GuardVerdict, type Inbox, type NearKnowledge, type Steered, type ToolOutcome } from '../types.js';
import { noticeDue } from '../turnsNotice.js';
import { rulesText, touchedPaths, type NearRules } from '../projectRules.js';
import { compact, compactionDue, isOverflow, MAX_OVERFLOW_COMPACTIONS, prunedContext, prunedEnough, windowRefusal, type KeepFull } from './compaction.js';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { turnMeter } from './meter.js';
import { checkedCall, rawArguments } from './toolCallRepair.js';
import { offerOf, shownCall, unwrapped } from './deferral.js';
import { openSession, type SessionStore } from './sessionStore.js';
import { loops } from './repetition.js';
import { capped, resultChars, turnBudget, type TurnBudget } from './toolOutput.js';
import { callsOf, textOf, ModelError, ModelLimited, PERSON_WAIT_CACHE_TTL, type Usage, type Answer, type JsonObjectSchema, type Message, type ModelLimits, type ModelPort, type Part, type Picture, type ToolDecl, type TurnEvent } from './transcript.js';

export const TOOL_ERROR_CHARS = 2048;
export const EMPTY_ANSWER_NOTE = 'Your last answer was empty. Continue the task, or say what you finished and why.';
export const MAX_LENGTH_CUTS = 3;
export const CONTINUE_AFTER_CUT = 'Your last answer was cut off by the output limit. Continue from where it stopped, and break the remaining work into smaller pieces.';
export const STOPPED_TOOL = 'The run was stopped before this tool ran.';
export const PREFIX_MISMATCH = 'prefix_binding_mismatch';
export const WITHDRAWN_TOOL = 'This tool is not available in this run. Go on without it.';

export interface ToolAnswer { text: string; isError?: boolean; pictures?: Picture[]; spent?: Usage; app?: ToolApp }
export interface LoopTool {
  name: string;
  guardName?: string;
  description: string;
  inputSchema: JsonObjectSchema;
  input: z.ZodType<Record<string, unknown>>;
  parallel: boolean;
  kept?(context: Message[]): string;
  deferred?: boolean;
  run(input: Record<string, unknown>, signal: AbortSignal): ToolAnswer | Promise<ToolAnswer>;
}

export interface LoopSpec {
  port: ModelPort;
  model: string;
  effort?: Effort | undefined;
  system: string;
  tools: LoopTool[];
  prompt: Part[];
  maxTurns: number;
  signal: AbortSignal;
  guard: (tool: string, input: Record<string, unknown>, counted: boolean) => GuardVerdict | Promise<GuardVerdict>;
  after?: ((outcome: ToolOutcome) => AfterVerdict) | undefined;
  store: SessionStore;
  scratch: string;
  inbox?: Inbox | undefined;
  waitsOnPerson?: (() => boolean) | undefined;
  sessionId: string | null;
  fork: boolean;
  taskId: string | null;
  compactor?: Compactor | undefined;
  streams?: boolean | undefined;
  compactOnly?: boolean | undefined;
  elapsed?: (() => string) | undefined;
  nearRules?: NearRules | undefined;
  nearKnowledge?: NearKnowledge | undefined;
  hooks?: LoopHooks | undefined;
}
export interface Compactor { port: ModelPort; model: string; output: number }
export interface LoopHooks {
  before(tool: string, input: Record<string, unknown>): Promise<string | null>;
  after(tool: string, input: Record<string, unknown>, output: string, ok: boolean): Promise<string>;
  stopping(again: boolean): Promise<string | null>;
  compacting(): Promise<void>;
}

type Finished = AgentEventOf<'finished'>;
type ToolResult = Extract<Part, { type: 'tool_result' }>;
type ToolCall = Extract<Part, { type: 'tool_call' }>;
interface Run {
  spec: LoopSpec;
  id: string;
  system: string;
  context: Message[];
  tools: Map<string, LoopTool>;
  hidden: Map<string, LoopTool>;
  decls: ToolDecl[];
  withdrawn: Set<string>;
  dropping: boolean;
  lost: Set<string>;
  turns: number;
  noticed: boolean;
  cuts: number;
  meter: ReturnType<typeof turnMeter>;
  limits: ModelLimits;
  lastInput: number;
  overflows: number;
  prunedAt: number;
  ended: string | null;
  emptied: boolean;
  took: Map<string, number>;
  apps: Map<string, ToolApp>;
  held: boolean;
}

const failure = (id: string, text: string): ToolResult => ({ type: 'tool_result', id, text: text.slice(0, TOOL_ERROR_CHARS), isError: true, pictures: [] });
const stopped = (): Finished => ({ type: 'finished', ok: false, error: m().runStopped });
const failed = (error: string): Finished => ({ type: 'finished', ok: false, error });

function remember(run: Run, message: Message) {
  run.context.push(message);
  run.spec.store.append(run.id, { kind: 'message', message });
}

async function malformed(run: Run, call: ToolCall, answer: string): Promise<ToolResult> {
  const verdict = await run.spec.guard(MALFORMED_CALL, { tool: call.name, raw: rawArguments(call.input) }, true);
  if (verdict.end) {
    run.ended = verdict.end;
    return failure(call.id, verdict.reason ?? verdict.end);
  }
  return failure(call.id, verdict.note ? `${answer}\n\n${verdict.note}` : answer);
}

interface Ran { result: ToolResult; notes: string; ran: boolean }
const refused = (result: ToolResult): Ran => ({ result, notes: '', ran: false });

async function callTool(run: Run, call: ToolCall): Promise<Ran> {
  const { signal, guard } = run.spec;
  if (signal.aborted || run.ended) return refused(failure(call.id, STOPPED_TOOL));
  if (run.withdrawn.has(call.name)) return refused(failure(call.id, WITHDRAWN_TOOL));
  const target = unwrapped(call, run.hidden);
  if ('answer' in target) return refused(failure(call.id, target.answer));
  const checked = checkedCall(target, run.hidden.has(target.name) ? run.hidden : run.tools);
  if (!checked.ok) return refused(await malformed(run, call, checked.answer));
  const { tool, parsed } = checked;
  const verdict = await guard(tool.guardName ?? call.name, parsed, true);
  if (!verdict.allow) {
    if (verdict.end) run.ended = verdict.end;
    return refused(failure(call.id, verdict.reason ?? m().deniedByPolicy));
  }
  const name = tool.guardName ?? call.name;
  const stopped = await run.spec.hooks?.before(name, parsed) ?? null;
  if (stopped !== null) return refused(failure(call.id, stopped));
  const began = performance.now();
  const ran = await ranTool(run, tool, parsed, call.id);
  const after = timed(run, call.id, { tool: name, input: parsed, ok: !ran.isError, ms: Math.round(performance.now() - began), output: ran.text });
  const heard = await run.spec.hooks?.after(name, parsed, ran.text, !ran.isError) ?? '';
  return { result: ran, notes: [verdict.note, after.note, heard].filter(Boolean).join('\n\n'), ran: true };
}

async function ranTool(run: Run, tool: LoopTool, parsed: Record<string, unknown>, id: string): Promise<ToolResult> {
  try {
    const answer = await tool.run(parsed, run.spec.signal);
    if (answer.spent) run.meter.spentByTool(answer.spent);
    if (answer.app) run.apps.set(id, answer.app);
    return { type: 'tool_result', id, text: answer.text, isError: answer.isError ?? false, pictures: answer.pictures ?? [] };
  } catch (error) {
    return failure(id, error instanceof Error ? error.message : String(error));
  }
}

function fitted(run: Run, { result, notes, ran }: Ran, budget: TurnBudget): ToolResult {
  if (!ran) return result;
  const text = capped(result.text, resultChars(run.limits.window), run.spec.scratch, budget);
  return { ...result, text: notes ? `${text}\n\n${notes}` : text };
}

function timed(run: Run, id: string, outcome: ToolOutcome): AfterVerdict {
  run.took.set(id, outcome.ms);
  const after = run.spec.after?.(outcome) ?? {};
  if (after.end) run.ended ??= after.end;
  return after;
}

function resultEvent(run: Run, r: ToolResult): AgentEvent {
  const ms = run.took.get(r.id);
  const app = run.apps.get(r.id);
  run.took.delete(r.id);
  run.apps.delete(r.id);
  return { type: 'tool_result', ok: !r.isError, text: r.text.slice(0, RESULT_TEXT_CHARS), id: r.id, output: r.text.slice(0, RESULT_OUTPUT_CHARS), images: r.pictures, ...(ms === undefined ? {} : { ms }), ...(app ? { app } : {}) };
}

async function* callTools(run: Run, calls: ToolCall[]): AsyncGenerator<AgentEvent, ToolResult[]> {
  const budget = turnBudget(run.limits.window);
  if (calls.every((c) => run.tools.get(c.name)?.parallel === true)) {
    const all = (await Promise.all(calls.map((c) => callTool(run, c)))).map((ran) => fitted(run, ran, budget));
    for (const r of all) yield resultEvent(run, r);
    if (run.meter.takeToolSpent()) yield { type: 'pulse', pulse: run.meter.pulse() };
    return all;
  }
  const results: ToolResult[] = [];
  for (const call of calls) {
    const r = fitted(run, await callTool(run, call), budget);
    yield resultEvent(run, r);
    results.push(r);
  }
  if (run.meter.takeToolSpent()) yield { type: 'pulse', pulse: run.meter.pulse() };
  return results;
}

async function* compactNow(run: Run): AsyncGenerator<AgentEvent, boolean> {
  await run.spec.hooks?.compacting();
  const { port, model, output } = run.spec.compactor ?? { ...run.spec, output: run.limits.output };
  const before = run.context;
  const kept = (tail: Message[]) => run.spec.tools.flatMap((tool) => (tool.kept && !tool.kept(tail) ? [tool.kept(before)] : [])).filter(Boolean).join('\n\n');
  const work = compact({ port, model, signal: run.spec.signal, output, context: run.context, inputTokens: run.lastInput, window: run.limits.window, kept });
  let step = await work.next();
  while (!step.done) {
    if (run.meter.take(step.value)) yield { type: 'pulse', pulse: run.meter.pulse() };
    step = await work.next();
  }
  const done = step.value;
  if (!done) return false;
  run.context = done.context;
  run.lastInput = done.after;
  run.spec.store.append(run.id, { kind: 'compaction', messages: done.context, before: done.before, after: done.after, stripped: done.stripped });
  yield { type: 'compacted', before: done.before, after: done.after, how: 'summary' };
  return true;
}

const keptIn = (scratch: string): KeepFull => (text) => {
  const file = join(scratch, `pruned-${randomUUID()}.txt`);
  try { writeFileSync(file, text); return file; } catch { return null; }
};

function pruned(run: Run): { before: number; after: number } | null {
  if (run.prunedAt === run.turns - 1) return null;
  const cut = prunedContext(run.context, run.limits.window, keptIn(run.spec.scratch));
  if (!cut.pruned) return null;
  const before = run.lastInput || cut.before;
  const after = Math.round(cut.after * (run.lastInput ? run.lastInput / Math.max(1, cut.before) : 1));
  run.context = cut.context;
  run.lastInput = after;
  run.prunedAt = run.turns;
  run.spec.store.append(run.id, { kind: 'compaction', messages: cut.context, before, after, stripped: cut.stripped });
  return { before, after };
}

async function* roomOrGrowth(run: Run): AsyncGenerator<AgentEvent> {
  const grown = await run.spec.port.grow?.(run.spec.model);
  if (grown?.window && grown.window > (run.limits.window ?? 0) && !compactionDue(run.lastInput, grown.window)) { run.limits = grown; return; }
  yield* makeRoom(run);
}

async function* makeRoom(run: Run): AsyncGenerator<AgentEvent> {
  const cut = pruned(run);
  if (cut) yield { type: 'compacted', ...cut, how: 'pruned' };
  if (cut && prunedEnough(cut.after, run.limits.window)) return;
  yield* compactNow(run);
}

function drafter() {
  let index = -1;
  let thinking: boolean | null = null;
  return function* drafted(ev: TurnEvent): Generator<AgentEvent> {
    if (ev.kind === 'retry') yield { type: 'draft', draft: { kind: 'retry', attempt: ev.attempt, max: ev.max, delayMs: ev.delayMs, error: ev.error } };
    if (ev.kind !== 'text') return;
    if (thinking !== ev.thinking) {
      index += 1;
      thinking = ev.thinking;
      yield { type: 'draft', draft: { kind: 'block', index, block: ev.thinking ? 'thinking' : 'text' } };
    }
    yield { type: 'draft', draft: { kind: 'delta', index, text: ev.text } };
  };
}

async function* ask(run: Run): AsyncGenerator<AgentEvent, Answer> {
  const { port, model, effort, signal, streams } = run.spec;
  let answer: Answer | null = null;
  const cacheTtl = run.spec.waitsOnPerson?.() ? PERSON_WAIT_CACHE_TTL : undefined;
  const drafted = drafter();
  if (streams) yield { type: 'draft', draft: { kind: 'message' } };
  for await (const ev of port.turn({ model, effort, signal, system: run.system, tools: run.decls, messages: run.context, sessionId: run.id, cacheTtl, dropMismatchedThinking: run.dropping }, run.limits.output)) {
    if (ev.kind === 'answer') answer = ev.answer;
    if (run.meter.take(ev)) yield { type: 'pulse', pulse: run.meter.pulse() };
    if (streams) yield* drafted(ev);
  }
  if (!answer) throw new Error(m().sessionNoResult);
  return answer;
}

function* told(message: Message): Generator<AgentEvent> {
  for (const part of message.parts) {
    if (part.type === 'text' && part.text.trim()) yield { type: 'message', text: part.text };
    else if (part.type === 'thinking' && part.text.trim()) yield { type: 'thinking', text: part.text };
    else if (part.type === 'tool_call') {
      const shown = shownCall(part.name, part.input);
      yield { type: 'tool_call', name: shown.name, summary: summarize(shown.input), id: part.id, input: shown.input };
    }
  }
}

async function held(run: Run): Promise<Finished | null> {
  const more = await run.spec.hooks?.stopping(run.held) ?? null;
  run.held = more !== null;
  if (more === null) return { type: 'finished', ok: true };
  remember(run, { role: 'user', parts: [{ type: 'text', text: more }] });
  return null;
}

const emptyAnswer = (message: Message): boolean => !textOf(message) && callsOf(message).length === 0;
function askedAgain(run: Run): Finished | null {
  if (run.emptied) return failed(m().answerEmpty);
  run.emptied = true;
  remember(run, { role: 'user', parts: [{ type: 'text', text: EMPTY_ANSWER_NOTE }] });
  return null;
}

const textsOf = (context: Message[]): string[] => context.flatMap((message) => (message.role === 'user' ? message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])) : []));
function rulesNear(run: Run, calls: ToolCall[]): string {
  if (!calls.length) return '';
  const paths = calls.flatMap((call) => touchedPaths(call.input));
  const given = textsOf(run.context);
  const seen = (text: string) => given.some((one) => one.includes(text));
  const rules = (run.spec.nearRules?.(paths) ?? []).map(rulesText).filter((text) => !seen(text));
  const known = (run.spec.nearKnowledge?.(paths, (_, text) => seen(text)) ?? []).map((one) => one.text);
  return [...rules, ...known].join('\n\n');
}

async function* settle(run: Run, answer: Answer): AsyncGenerator<AgentEvent, Finished | null> {
  switch (answer.stop) {
    case 'refusal': return failed(m().modelRefused(answer.refusal));
    case 'done': return emptyAnswer(answer.message) ? askedAgain(run) : held(run);
    case 'length': {
      if (run.cuts >= MAX_LENGTH_CUTS) return failed(m().answerCut);
      run.cuts += 1;
      remember(run, { role: 'user', parts: [{ type: 'text', text: CONTINUE_AFTER_CUT }] });
      return null;
    }
    case 'tools': {
      run.cuts = 0;
      const calls = callsOf(answer.message);
      const parts: Part[] = yield* callTools(run, calls);
      const near = rulesNear(run, calls.filter((call) => parts.some((part) => part.type === 'tool_result' && part.id === call.id && !part.isError)));
      if (near) parts.push({ type: 'text', text: near });
      if (noticeDue(run.turns, run.spec.maxTurns, run.noticed)) {
        run.noticed = true;
        parts.push({ type: 'text', text: m().turnsNotice(run.turns, run.spec.maxTurns) });
      }
      const elapsed = run.spec.elapsed?.() ?? '';
      if (elapsed) parts.push({ type: 'text', text: elapsed });
      remember(run, { role: 'user', parts });
      return run.ended ? failed(run.ended) : null;
    }
    default: { const unknown: never = answer.stop; return unknown; }
  }
}

async function* overflowed(run: Run, error: unknown): AsyncGenerator<AgentEvent, Finished | null> {
  if (!isOverflow(error) || run.overflows >= MAX_OVERFLOW_COMPACTIONS || run.spec.signal.aborted) return yield* modelFailed(run.spec.signal, error);
  run.overflows += 1;
  run.turns -= 1;
  try { return (yield* compactNow(run)) ? null : yield* modelFailed(run.spec.signal, error); }
  catch (failure) { return yield* modelFailed(run.spec.signal, failure); }
}

function* modelFailed(signal: AbortSignal, error: unknown): Generator<AgentEvent, Finished> {
  if (signal.aborted) return stopped();
  if (error instanceof ModelLimited) yield { type: 'limited', until: error.until };
  if (error instanceof ModelError) return { type: 'finished', ok: false, error: error.message, kind: error.kind };
  return failed(error instanceof Error ? error.message : String(error));
}

function* droppedFromNowOn(run: Run, error: unknown): Generator<AgentEvent, boolean> {
  if (run.dropping || !(error instanceof ModelError) || error.kind !== 'thinking_binding' || run.spec.signal.aborted) return false;
  run.dropping = true;
  run.turns -= 1;
  run.spec.store.append(run.id, { kind: 'binding', drop: true, turn: run.turns + 1, lost: [] });
  yield { type: 'thinking_lost', blocks: 0, reason: PREFIX_MISMATCH, fallback: true };
  return true;
}

function* noted(run: Run, answer: Answer): Generator<AgentEvent> {
  const fresh = (answer.lost ?? []).filter((l) => !run.lost.has(l.key));
  if (!fresh.length) return;
  for (const l of fresh) run.lost.add(l.key);
  run.spec.store.append(run.id, { kind: 'binding', drop: false, turn: run.turns, lost: fresh });
  for (const reason of new Set(fresh.map((l) => l.reason))) yield { type: 'thinking_lost', blocks: fresh.filter((l) => l.reason === reason).length, reason, fallback: false };
}

const withoutCalls = (message: Message): Message => ({ ...message, parts: message.parts.filter((p) => p.type !== 'tool_call') });

async function* summedUp(run: Run): AsyncGenerator<AgentEvent, string> {
  remember(run, { role: 'user', parts: [{ type: 'text', text: m().turnsSummaryAsk }] });
  let answer: Answer;
  try { answer = yield* ask(run); } catch { return ''; }
  const message = withoutCalls(answer.message);
  remember(run, message);
  yield* told(message);
  return textOf(message).trim();
}

async function* step(run: Run): AsyncGenerator<AgentEvent, Finished | null> {
  if (run.spec.signal.aborted) return stopped();
  if (run.turns >= run.spec.maxTurns) return { type: 'finished', ok: false, error: m().turnsOut(run.spec.maxTurns), outOfTurns: true, summary: yield* summedUp(run) };
  run.turns += 1;
  const steered = run.spec.inbox?.take() ?? [];
  if (steered.length) remember(run, { role: 'user', parts: steered.flatMap(steeredParts) });
  let answer: Answer;
  try {
    if (compactionDue(run.lastInput, run.limits.window)) yield* roomOrGrowth(run);
    answer = yield* ask(run);
  } catch (error) { return (yield* droppedFromNowOn(run, error)) ? null : yield* overflowed(run, error); }
  run.lastInput = answer.usage.input;
  yield* noted(run, answer);
  const looped = answer.message.parts.some((p) => (p.type === 'text' || p.type === 'thinking') && loops(p.text));
  const message = answer.stop === 'length' || looped ? withoutCalls(answer.message) : answer.message;
  remember(run, message);
  yield* told(message);
  return looped ? failed(m().answerLoops) : yield* settle(run, answer);
}

function declared(store: SessionStore, id: string, earlier: ToolDecl[], offered: ToolDecl[]): ToolDecl[] {
  const known = new Set(earlier.map((d) => d.name));
  const added = offered.filter((d) => !known.has(d.name));
  const all = [...earlier, ...added];
  if (added.length) store.append(id, { kind: 'tools', tools: all });
  return all;
}

async function* limitsFor(spec: LoopSpec): AsyncGenerator<AgentEvent, ModelLimits | null> {
  try {
    const limits = await spec.port.limits(spec.model);
    const refused = windowRefusal(limits.window);
    if (!refused) return limits;
    yield failed(refused);
  } catch (error) {
    yield yield* modelFailed(spec.signal, error);
  }
  return null;
}

const steeredParts = (one: Steered): Part[] => (typeof one === 'string' ? [{ type: 'text', text: one }] : [...one.images.map((picture): Part => ({ type: 'image', picture })), { type: 'text', text: one.text }]);

function* filled(run: Run): Generator<AgentEvent> {
  if (!run.spec.streams || !run.limits.window || !run.lastInput) return;
  const total = run.lastInput;
  yield { type: 'context', measured: { total, parts: [], systemTools: [], mcpTools: [], promptSections: [] }, fill: { total, max: run.limits.window, model: run.spec.model, parts: [] } };
}

async function* compactedOnly(run: Run): AsyncGenerator<AgentEvent, Finished> {
  run.lastInput = 0;
  return (yield* compactNow(run)) ? { type: 'finished', ok: true } : failed(m().nothingToCompact);
}

export async function* runLoop(spec: LoopSpec): AsyncGenerator<AgentEvent> {
  const limits = yield* limitsFor(spec);
  if (!limits) return;
  const opened = openSession(spec.store, { sessionId: spec.sessionId, fork: spec.fork, taskId: spec.taskId, system: spec.system });
  if (!opened) { yield failed(m().sessionLost); return; }
  yield { type: 'started', sessionId: opened.id, model: spec.model };
  const offer = offerOf(spec.tools);
  const offered = new Set(offer.decls.map((d) => d.name));
  const decls = declared(spec.store, opened.id, opened.tools, offer.decls);
  const run: Run = {
    spec, id: opened.id, system: opened.system, context: opened.context,
    tools: new Map(offer.shown.map((t) => [t.name, t])), hidden: offer.hidden, decls,
    withdrawn: new Set(decls.flatMap((d) => (offered.has(d.name) || offer.hidden.has(d.name) ? [] : [d.name]))), dropping: opened.dropping, lost: opened.lost,
    turns: 0, noticed: false, cuts: 0, meter: turnMeter(), limits, lastInput: 0, overflows: 0, prunedAt: -1, ended: null, emptied: false, took: new Map(), apps: new Map(), held: false,
  };
  yield { type: 'pulse', pulse: run.meter.pulse() };
  let end: Finished | null = null;
  try {
    if (spec.compactOnly) end = yield* compactedOnly(run);
    else remember(run, { role: 'user', parts: spec.prompt });
    while (!end) end = yield* step(run);
  } catch (error) {
    end = yield* modelFailed(run.spec.signal, error);
  }
  yield* filled(run);
  yield { type: 'usage', turns: run.turns };
  yield end;
}
