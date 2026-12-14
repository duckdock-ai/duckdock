import { z } from 'zod';
import { setTask, type Stage, type Task } from '../db.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { MINUTE_MS } from '../platform/units.js';
import { authorOf } from '../services/connectionOwner.js';
import { METHODS, connectionService, signedReply, signedRequest, stepConnection, type StepConnection } from '../services/serviceCommands.js';
import { actionOf as describedAction } from '../services/serviceRegistry.js';
import { actionRequest } from '../services/actionRequest.js';
import { ACTION_INPUT, filledPath, refOf, runSince, type RunWatch, type ServiceAction } from '../services/services.shared.js';
import { type StepResult, type Held, ends, holds, waits, isHeld } from '../shapes/stepResult.shared.js';
import { PASS } from './steps.js';
import { answerFields } from './stepField.js';
import type { Tried } from '../shapes/stepValues.shared.js';
import type { TryOut } from './stepRegistry.js';
import { withTask } from './stepText.js';

export const outsideRunFailedInput = (state: string, link: string) => `The run in the outside service ended as "${state}": ${link}. Find the cause and fix it.`;

const REFUSAL_CHARS = 600;
const RUN_POLL_MS = 20_000;
const CLOCK_SLACK_MS = 10_000;
const FAIL = 'fail';

const inJson = (value: string) => JSON.stringify(value).slice(1, -1);
const whyOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
interface Sending { via: StepConnection; product?: string | undefined; method: (typeof METHODS)[number]; path: string; body?: string | undefined; label: string; mustBeTrue?: string | undefined }
type Sent = { refused: string } | { status: number; output: { command: string; passed: boolean; output: string } };

async function answered({ via, product, method, path, body, mustBeTrue }: Sending) {
  const reply = await signedRequest({ connection: via.ref, viewer: via.viewer, product, method, path, ...(body === undefined ? {} : { body }) });
  const agreed = reply.ok && (!mustBeTrue || !!readJson(reply.body, z.record(z.string(), z.unknown()), {})[mustBeTrue]);
  return { reply, agreed };
}

async function send(task: Task, stage: Stage, sending: Sending): Promise<Sent> {
  const { via, method, path, label } = sending;
  setTask(task.id, { activity: m().requesting(via.name, method, path), heartbeat: Date.now() }, false);
  try {
    const { reply, agreed } = await answered(sending);
    if (!agreed) return { refused: m().requestRefused(stage.name, via.name, reply.status, reply.body.slice(0, REFUSAL_CHARS)) };
    return { status: reply.status, output: { command: label, passed: true, output: `${reply.status}\n${reply.body}` } };
  } catch (e) { return { refused: m().requestRefused(stage.name, via.name, 0, whyOf(e)) }; }
}

const settled = (stage: Stage, via: StepConnection, sent: Sent): StepResult =>
  ('refused' in sent ? holds(sent.refused) : ends(PASS, { note: m().requestPassed(stage.name, via.name, sent.status), output: sent.output }));

type Settings = Pick<Stage, 'name' | 'settings'>;
function requestOf(stage: Settings, task: Task | null, author: string): Sending | Held {
  const { path = '', body = '' } = stage.settings ?? {};
  const via = stepConnection(stage.settings, author);
  const method = METHODS.find((one) => one === stage.settings?.method) ?? 'GET';
  if (!via.ref || !path.trim().startsWith('/')) return holds(m().requestNotSet(stage.name));
  const sent = withTask(path.trim(), task, encodeURIComponent);
  return { via, method, path: sent, body: body.trim() ? withTask(body, task, inJson) : undefined, label: `${method} ${sent}` };
}

export async function requestStep(task: Task, stage: Stage): Promise<StepResult> {
  const asked = requestOf(stage, task, authorOf(task));
  return isHeld(asked) ? asked : settled(stage, asked.via, await send(task, stage, asked));
}

export interface Waiting { since: number; woken: boolean; withinMs: number }
interface Watched { action: ServiceAction; watch: RunWatch; values: Record<string, string>; sending: Sending }

async function watched(task: Task, stage: Stage, { action, watch, values, sending }: Watched, { since, woken, withinMs }: Waiting): Promise<StepResult> {
  const { via } = sending;
  const label = `${via.name}: ${action.id}`;
  let run;
  try {
    const reply = await signedReply({ connection: via.ref, viewer: via.viewer, product: sending.product, method: 'GET', path: filledPath(watch.path, values, watch.whole) });
    if (!reply.ok) return holds(m().requestRefused(stage.name, via.name, reply.status, reply.text.slice(0, REFUSAL_CHARS)));
    run = runSince(watch, readJson(reply.text, z.unknown(), null), since - CLOCK_SLACK_MS);
  } catch (e) { return holds(m().requestRefused(stage.name, via.name, 0, whyOf(e))); }
  if (run?.done) {
    const output = { command: label, passed: run.passed, output: `${run.state}\n${run.link}` };
    return run.passed ? ends(PASS, { note: m().outsideRunPassed(stage.name, run.link), output }) : ends(FAIL, { note: m().outsideRunFailed(stage.name, run.state, run.link), input: outsideRunFailedInput(run.state, run.link), output });
  }
  if (!run && !woken) {
    const sent = await send(task, stage, sending);
    if ('refused' in sent) return holds(sent.refused);
  }
  if (Date.now() - since > withinMs) return holds(m().outsideRunTimedOut(stage.name, Math.round(withinMs / MINUTE_MS), run?.link ?? ''));
  setTask(task.id, { activity: m().outsideRunWaiting(stage.name, run?.link ?? ''), heartbeat: Date.now() }, false);
  return waits(Date.now() + RUN_POLL_MS);
}

interface Acting { action: ServiceAction; values: Record<string, string>; sending: Sending }
function actionOf(stage: Settings, task: Task | null, author: string): Acting | Held {
  const { action: asked = '' } = stage.settings ?? {};
  const via = stepConnection(stage.settings, author);
  const ref = refOf(asked);
  const action = describedAction(connectionService(via.ref, via.viewer), ref);
  if (!action) return holds(m().actionNotSet(stage.name));
  const values = Object.fromEntries(action.fields.map((field) => [field.id, withTask(stage.settings?.[`${ACTION_INPUT}${field.id}`] ?? '', task).trim()]));
  const missing = action.fields.find((field) => field.required && !values[field.id]);
  if (missing) return holds(m().actionFieldMissing(stage.name, missing.id));
  return { action, values, sending: { via, product: ref.product, method: action.method, ...actionRequest(action, values), label: `${via.name}: ${action.id}`, mustBeTrue: action.mustBeTrue } };
}

export async function serviceStep(task: Task, stage: Stage, waiting: Waiting): Promise<StepResult> {
  const acting = actionOf(stage, task, authorOf(task));
  if (isHeld(acting)) return acting;
  if (acting.action.watch) return watched(task, stage, { ...acting, watch: acting.action.watch }, waiting);
  return settled(stage, acting.sending.via, await send(task, stage, acting.sending));
}

async function tried(sending: Sending): Promise<Tried> {
  const { method, path, body } = sending;
  const { reply, agreed } = await answered(sending);
  return { passed: agreed, status: reply.status, sent: `${method} ${path}${body ? `\n${body}` : ''}`, answer: reply.body, fields: answerFields(reply.body) };
}
export async function triedRequest({ stage, task, author }: TryOut): Promise<Tried | Held> {
  const asked = requestOf(stage, task, author);
  return isHeld(asked) ? asked : tried(asked);
}
export async function triedAction({ stage, task, author }: TryOut): Promise<Tried | Held> {
  const asked = actionOf(stage, task, author);
  return isHeld(asked) ? asked : tried(asked.sending);
}
