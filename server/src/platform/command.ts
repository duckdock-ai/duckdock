import { z } from 'zod';
import { announce } from './bus.js';
import type { PointAct, PointKind, Pointed } from './pointer.shared.js';

export type Actor =
  | { kind: 'operator'; person?: PersonRef }
  | { kind: 'lead'; projectId: string; behalf?: PersonRef; mode?: LeadMode; reviewing?: boolean; agreed?: (command: string) => boolean }
  | { kind: 'agent'; name: string; projectId: string; taskId: string | null }
  | { kind: 'external'; name: string; person?: PersonRef };

export const LEAD_MODES = ['read', 'ask', 'auto'] as const;
export type LeadMode = (typeof LEAD_MODES)[number];
export class ConsentNeeded extends Error {
  constructor(readonly command: string, readonly input: unknown) { super(command); }
}

export interface PersonRef { id: string; name: string; effects: Effect[]; manage: boolean }

export const agentActor = (run: { author: string; projectId: string; taskId: string | null }): Actor => ({ kind: 'agent', name: run.author, projectId: run.projectId, taskId: run.taskId });
export const actorName = (a: Actor): string => (a.kind === 'operator' ? a.person?.name ?? 'operator' : a.kind === 'lead' ? 'lead agent' : a.name);
export const isPerson = (a: Actor) => a.kind === 'operator' || a.kind === 'external';
export const mayManage = (a: Actor) => { const person = a.kind === 'operator' ? a.person : a.kind === 'lead' ? a.behalf : null; return person !== null && (!person || person.manage); };
export const personOf = (a: Actor): PersonRef | undefined => (a.kind === 'operator' || a.kind === 'external' ? a.person : a.kind === 'lead' ? a.behalf : undefined);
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
}

export const LEAD_USES = ['free', 'ask', 'never'] as const;
export type LeadUse = (typeof LEAD_USES)[number];
export interface Listed { name: string; effect: Effect; description: string; lead: LeadUse; shape: () => unknown; problem: (input: unknown) => string | null; run: (input: unknown, actor: Actor) => unknown }
const registry = new Map<string, Listed>();
export const commands = () => [...registry.values()];
export const commandNamed = (name: string) => registry.get(name);
export const forget = (name: string): void => { registry.delete(name); };

export interface Touch { kind: PointKind; id: string; act: PointAct }
export function touched(actor: Actor, touches: Touch[]) {
  if (actor.kind !== 'lead') return;
  for (const touch of touches) announce({ type: 'point', project_id: actor.projectId, person: actor.behalf?.id ?? null, ...touch } satisfies Pointed & { type: 'point' });
}

let forbids = () => 'forbidden';
let readOnly = (name: string) => `read only: ${name}`;
export function onForbid(text: () => string, onlyReads: (name: string) => string) { forbids = text; readOnly = onlyReads; }
export const forbiddenText = () => forbids();

export function define<I, O>(c: Command<I, O>): Command<I, O> {
  registry.set(c.name, { name: c.name, effect: c.effect, description: c.description, lead: c.lead ?? (c.effect === 'destructive' ? 'ask' : 'free'), shape: () => z.toJSONSchema(c.input, { io: 'input' }), problem: (input) => inputProblem(c, input), run: (input, actor) => run(c, input, actor) });
  return c;
}

function leadMay(actor: Actor, name: string, effect: Effect, input: unknown): void {
  if (actor.kind !== 'lead' || effect === 'read' || !actor.mode || actor.mode === 'auto') return;
  if (actor.mode === 'read') throw new CommandError('forbidden', readOnly(name));
  if (!actor.agreed?.(name)) throw new ConsentNeeded(name, input);
}

function inputProblem<I, O>(command: Command<I, O>, input: unknown): string | null {
  const parsed = command.input.safeParse(input);
  return parsed.success ? null : `${command.name}: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'input'} ${i.message}`).join('; ')}`;
}

export function run<I, O>(command: Command<I, O>, input: unknown, actor: Actor): O {
  const parsed = command.input.safeParse(input);
  if (!parsed.success) throw new CommandError('invalid', inputProblem(command, input) ?? command.name);
  if (!allows(actor, command.effect)) throw new CommandError('forbidden', forbids());
  leadMay(actor, command.name, command.effect, parsed.data);
  const output = command.run(parsed.data, actor);
  if (command.touches) touched(actor, command.touches(parsed.data, output));
  return output;
}
