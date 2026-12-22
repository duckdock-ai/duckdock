import { AsyncLocalStorage } from 'node:async_hooks';
import { z } from 'zod';
import { announce } from './bus.js';
import type { PointAct, PointKind, Pointed } from './pointer.shared.js';
import type { DraftForm } from './draft.shared.js';
import { LEAD_MODES, type LeadMode } from './leadModes.shared.js';

export type Actor =
  | { kind: 'operator'; person?: PersonRef }
  | { kind: 'lead'; projectId: string; conversationId?: string; behalf?: PersonRef; mode?: LeadMode; reviewing?: boolean; agreed?: (command: string) => boolean; confirmed?: () => boolean; message?: () => number | undefined; did?: (done: LeadDid) => void }
  | { kind: 'agent'; name: string; projectId: string; taskId: string | null }
  | { kind: 'external'; name: string; person?: PersonRef; unattended?: boolean }
  | { kind: 'rule'; name: string; ruleId: string; projectId: string; by: string; decides: boolean; event: Record<string, string | number>; person?: PersonRef };

export { LEAD_MODES, type LeadMode };
export type ConsentRisk = Effect | 'grants';
export class ConsentNeeded extends Error {
  constructor(readonly command: string, readonly input: unknown, readonly lasting: boolean, readonly risk: ConsentRisk) { super(command); }
}

export class ProposeInstead extends Error {
  constructor(readonly command: string, readonly input: unknown, readonly elsewhere = false) { super(command); }
}

export interface PersonRef { id: string; name: string; effects: Effect[]; manage: boolean }

export const agentActor = (run: { author: string; projectId: string; taskId: string | null }): Actor => ({ kind: 'agent', name: run.author, projectId: run.projectId, taskId: run.taskId });
export const actorName = (a: Actor): string => (a.kind === 'operator' ? a.person?.name ?? 'operator' : a.kind === 'lead' ? 'lead agent' : a.name);
export const isPerson = (a: Actor) => a.kind === 'operator' || a.kind === 'external';
export const mayManage = (a: Actor) => { const person = a.kind === 'operator' ? a.person : a.kind === 'lead' ? a.behalf : null; return person !== null && (!person || person.manage); };
export const personOf = (a: Actor): PersonRef | undefined => (a.kind === 'operator' || a.kind === 'external' || a.kind === 'rule' ? a.person : a.kind === 'lead' ? a.behalf : undefined);
export const allows = (a: Actor, effect: Effect) => { const person = personOf(a); return !person || person.effects.includes(effect); };

export class CommandError extends Error {
  constructor(readonly code: 'invalid' | 'not_found' | 'forbidden' | 'conflict', message: string) { super(message); }
}

export type Effect = 'read' | 'write' | 'destructive';

export interface Command<I, O> {
  name: string;
  effect: Effect;
  description: string;
  input: z.ZodType<I>;
  run: (input: I, actor: Actor) => O;
  touches?(input: I, output: O): Touch[];
  lead?: Exclude<LeadUse, 'free'>;
  grants?: true | ((input: I) => boolean);
  rules?: Exclude<RuleUse, 'never'>;
  form?: (input: I) => DraftForm;
  action?(input: I, output: O): string | null;
}

export const RULE_USES = ['free', 'decides', 'never'] as const;
export type RuleUse = (typeof RULE_USES)[number];

export const LEAD_USES = ['free', 'ask', 'draft', 'never'] as const;
export type LeadUse = (typeof LEAD_USES)[number];
export interface Listed { name: string; effect: Effect; description: string; lead: LeadUse; grants: boolean; rules: RuleUse; shape: () => unknown; problem: (input: unknown) => string | null; form: (input: unknown) => DraftForm | null; run: (input: unknown, actor: Actor) => unknown }
const registry = new Map<string, Listed>();
export const commands = () => [...registry.values()];
export const commandNamed = (name: string) => registry.get(name);
export const forget = (name: string): void => { registry.delete(name); };

export interface Touch { kind: PointKind; id: string; act: PointAct }
export interface Done { command: string; input: Record<string, unknown> }
export interface LeadDid extends Done { touches: Touch[] }
const valuesOf = (input: unknown): Record<string, unknown> => (input && typeof input === 'object' && !Array.isArray(input) ? Object.fromEntries(Object.entries(input)) : {});
export function touched(actor: Actor, touches: Touch[], done?: Done) {
  if (actor.kind !== 'lead') return;
  const answers = actor.message?.();
  const by = { ...(actor.confirmed?.() ? { saved: true } : {}), ...(answers === undefined ? {} : { answers }) };
  for (const touch of touches) announce({ type: 'point', project_id: actor.projectId, person: actor.behalf?.id ?? null, ...touch, ...done, ...by } satisfies Pointed & { type: 'point' });
  if (done && touches.length) actor.did?.({ ...done, touches });
}

let forbids = () => 'forbidden';
let draftOnly = (name: string) => `draft first: ${name}`;
const planOnly = (name: string) => `This conversation is in Plan: "${name}" was not run. Propose the change with draft, so the person sees it and saves it or says what to change.`;
let ruleRefused = (name: string, use: RuleUse) => `a rule may not run ${name} (${use})`;
export function onForbid(text: () => string, onlyDrafted: (name: string) => string, notForRules: (name: string, use: RuleUse) => string) { forbids = text; draftOnly = onlyDrafted; ruleRefused = notForRules; }
export const forbiddenText = () => forbids();

export function define<I, O>(c: Command<I, O>): Command<I, O> {
  registry.set(c.name, { name: c.name, effect: c.effect, description: c.description, lead: leadUseOf(c, c.grants === true), grants: c.grants !== undefined, rules: c.rules ?? 'never', shape: () => z.toJSONSchema(c.input, { io: 'input' }), problem: (input) => inputProblem(c, input), form: (input) => formOf(c, input), run: (input, actor) => runNamed(c, input, actor) });
  return c;
}

type Grants<I> = Command<I, unknown>['grants'];
const grantsOf = <I>(grants: Grants<I>, input: I): boolean => (typeof grants === 'function' ? grants(input) : grants === true);
const leadUseOf = (c: { effect: Effect; lead?: LeadUse }, grants: boolean): LeadUse => c.lead ?? (grants || c.effect === 'destructive' ? 'ask' : 'free');

interface LeadCall { name: string; input: unknown }
const outerCall = new AsyncLocalStorage<LeadCall>();
const consented = new AsyncLocalStorage<string>();
export const consentedTo = <T>(command: string, work: () => T): T => consented.run(command, work);
const requested = new AsyncLocalStorage<true>();
export const askedByPerson = <T>(work: () => T): T => requested.run(true, work);
export const personAsked = (): boolean => requested.getStore() === true;
const withinCall = <T>(actor: Actor, call: LeadCall, work: () => T): T => (actor.kind !== 'lead' || outerCall.getStore() ? work() : outerCall.run(call, work));

const elsewhere = (actor: Extract<Actor, { kind: 'lead' }>, input: unknown): boolean => { const project = valuesOf(input).project_id; return typeof project === 'string' && project !== actor.projectId; };

function leadMay<I>(actor: Actor, command: { name: string; effect: Effect; lead?: LeadUse; grants?: Grants<I> }, input: I): void {
  if (actor.kind !== 'lead') return;
  const grants = grantsOf(command.grants, input);
  const use = leadUseOf(command, grants);
  if (use === 'never') throw new CommandError('forbidden', forbids());
  const changes = command.effect !== 'read';
  if (actor.confirmed?.() || (!changes && use !== 'ask')) return;
  const outer = outerCall.getStore() ?? { name: command.name, input };
  const ownInitiative = changes && !personAsked();
  if ((ownInitiative || (changes && elsewhere(actor, outer.input))) && actor.mode === 'read') throw new ProposeInstead(outer.name, outer.input, !ownInitiative);
  if (consented.getStore() === outer.name || actor.agreed?.(outer.name)) return;
  if (ownInitiative && actor.mode === 'ask') throw new CommandError('forbidden', planOnly(outer.name));
  if (use !== 'ask') return;
  throw new ConsentNeeded(outer.name, outer.input, false, grants ? 'grants' : command.effect);
}

function formOf<I, O>(command: Command<I, O>, input: unknown): DraftForm | null {
  if (!command.form) return null;
  const parsed = command.input.safeParse(input);
  return parsed.success ? command.form(parsed.data) : null;
}

export function leadDrafted(actor: Actor, command: { name: string; lead?: LeadUse }): void {
  if (actor.kind === 'lead' && command.lead === 'draft' && !actor.confirmed?.()) throw new CommandError('forbidden', draftOnly(command.name));
}

function ruleMay(actor: Actor, command: { name: string; rules?: RuleUse }): void {
  if (actor.kind !== 'rule') return;
  const use = command.rules ?? 'never';
  if (use === 'never' || (use === 'decides' && !actor.decides)) throw new CommandError('forbidden', ruleRefused(command.name, use));
}

const fieldsOf = (input: unknown): [string, unknown][] => (input && typeof input === 'object' && !Array.isArray(input) ? Object.entries(input) : []);
const wrapped = (schema: z.core.$ZodType): z.core.$ZodType | null => (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable || schema instanceof z.ZodDefault || schema instanceof z.ZodReadonly || schema instanceof z.ZodCatch ? schema.unwrap() : null);

export function unknownFields(schema: z.core.$ZodType, input: unknown, at: string[] = []): string[] {
  const inner = wrapped(schema);
  if (inner) return unknownFields(inner, input, at);
  if (schema instanceof z.ZodArray) return Array.isArray(input) ? input.flatMap((one, i) => unknownFields(schema.element, one, [...at, String(i)])) : [];
  if (!(schema instanceof z.ZodObject)) return [];
  const shape: Record<string, z.core.$ZodType> = schema.shape;
  const known = Object.keys(shape);
  return fieldsOf(input).flatMap(([key, value]) => {
    const field = shape[key];
    if (field) return unknownFields(field, value, [...at, key]);
    return schema._zod.def.catchall ? [] : [`${[...at, key].join('.')} is not a field here; the fields are ${known.join(', ')}`];
  });
}

function inputProblem<I, O>(command: Command<I, O>, input: unknown): string | null {
  const parsed = command.input.safeParse(input);
  const issues = parsed.success ? [] : parsed.error.issues.map((i) => `${i.path.join('.') || 'input'} ${i.message}`);
  const problems = [...unknownFields(command.input, input), ...issues];
  return problems.length ? `${command.name}: ${problems.join('; ')}` : null;
}

function runNamed<I, O>(command: Command<I, O>, input: unknown, actor: Actor): O {
  const problem = unknownFields(command.input, input).length ? inputProblem(command, input) : null;
  if (problem) throw new CommandError('invalid', problem);
  return run(command, input, actor);
}

export type ChangeKind = 'do' | 'undo' | 'redo';
export interface Recording { id: number; command: string; effect: Effect; actor: Actor; kind: ChangeKind; reverts: number | null; open: boolean; action: string | null }
export interface ChangeNote { id: number | null; summary: string }
const recording = new AsyncLocalStorage<Recording | null>();
const noting = new AsyncLocalStorage<ChangeNote>();
let recordings = 0;
let keep: (done: Recording) => ChangeNote | null = () => null;
export const onRecorded = (store: (done: Recording) => ChangeNote | null): void => { keep = store; };
export const recordingNow = (): Recording | undefined => { const now = recording.getStore(); return now?.open ? now : undefined; };
export const outsideRecording = <T>(work: () => T): T => recording.run(null, work);
export const notingChange = <T>(note: ChangeNote, work: () => T): T => noting.run(note, work);
export function reverting(id: number, kind: Exclude<ChangeKind, 'do'>, action: string | null): void {
  const now = recordingNow();
  if (now) { now.reverts = id; now.kind = kind; now.action = action; }
}
export function actorKey(a: Actor): string {
  if (a.kind === 'operator') return a.person ? `person:${a.person.id}` : 'operator';
  if (a.kind === 'lead') return `lead:${a.conversationId ?? a.projectId}`;
  if (a.kind === 'rule') return `rule:${a.ruleId}`;
  return `${a.kind}:${a.name}`;
}

function closed(done: Recording, ok: boolean, action: string | null = null): void {
  done.open = false;
  if (!ok) return;
  if (action !== null) done.action = action;
  const note = keep(done);
  const asked = noting.getStore();
  if (note && asked) Object.assign(asked, note);
}

function recorded<O>(done: Recording, work: () => O, said: (output: O) => string | null): O {
  let output: O;
  try { output = recording.run(done, work); } catch (e) { closed(done, false); throw e; }
  if (!(output instanceof Promise)) { closed(done, true, said(output)); return output; }
  output.then(() => closed(done, true, said(output)), () => closed(done, false));
  return output;
}

export function run<I, O>(command: Command<I, O>, input: unknown, actor: Actor): O {
  const parsed = command.input.safeParse(input);
  if (!parsed.success) throw new CommandError('invalid', inputProblem(command, input) ?? command.name);
  if (!allows(actor, command.effect)) throw new CommandError('forbidden', forbids());
  leadDrafted(actor, command);
  ruleMay(actor, command);
  const work = () => withinCall(actor, { name: command.name, input: parsed.data }, () => {
    leadMay(actor, command, parsed.data);
    const output = command.run(parsed.data, actor);
    if (command.touches) touched(actor, command.touches(parsed.data, output), { command: command.name, input: valuesOf(parsed.data) });
    return output;
  });
  if (command.effect === 'read' || recordingNow()) return work();
  recordings += 1;
  const said = (output: O): string | null => command.action?.(parsed.data, output) ?? null;
  return recorded({ id: recordings, command: command.name, effect: command.effect, actor, kind: 'do', reverts: null, open: true, action: null }, work, said);
}
