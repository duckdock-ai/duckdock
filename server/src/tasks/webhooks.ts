import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { HOOK_ACCEPTED, deleteWebhook, hookDeliveriesOf, hookDeliverySeen, hookDeliveryTask, getWebhook, listWebhooks, noteHookDelivery, putWebhook, type Webhook } from '../db.js';
import { open, seal } from '../agents/connections.js';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { announce } from '../platform/lifecycle.js';
import { readJson } from '../platform/stored.js';
import { DAY_MS } from '../platform/units.js';
import { projectSettingsForm } from '../platform/settingPlaces.shared.js';
import { checkStartRoute, manageStarts as manage, startFields, startTask } from './taskStarts.js';
import { verifyDelivery, type WebhookRefusal } from './webhookSignature.js';

export const WEBHOOK_PATH = '/hooks/';
export const MAX_WEBHOOK_BODY_BYTES = 1_048_576;
export const DELIVERIES_SHOWN = 20;
const REFUSED_KEPT = 20;
const ACCEPTED_KEPT_DAYS = 30;
const SECRET_BYTES = 32;
export const MAX_HEADER_CHARS = 2_000;

const reach = (id: string): Webhook => { const hook = getWebhook(id); if (!hook) throw new CommandError('not_found', m().webhookMissing); return hook; };
const freshSecret = () => `whsec_${randomBytes(SECRET_BYTES).toString('base64url')}`;
const shownDelivery = ({ id, delivery, received, outcome, kind, task_id }: ReturnType<typeof hookDeliveriesOf>[number]) => ({ id, delivery, received, outcome, kind, task_id });
export const shownWebhook = ({ secret: _secret, ...hook }: Webhook) => ({ ...hook, path: `${WEBHOOK_PATH}${hook.id}`, deliveries: hookDeliveriesOf(hook.id, DELIVERIES_SHOWN).map(shownDelivery) });

export const webhookList = define({
  name: 'webhook.list',
  effect: 'read',
  description: 'The inbound webhooks of a project: each is an address an outside service posts signed events to; every verified delivery creates and starts a task and raises the service.event task event, so the project rules decide what else happens. Each comes with its path on this server and its latest deliveries.',
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }) => listWebhooks(project_id).map(shownWebhook),
});

export const webhookSave = define({
  name: 'webhook.save',
  lead: 'draft',
  form: () => projectSettingsForm(['webhooks']),
  effect: 'write',
  description: 'Make an inbound webhook for a project, or change one by id. Each delivery that passes the signature check creates a task with the given title and description and starts it on the given pipeline or with the given agent, or as the project would choose; the title and the description take {{event.path}} from the JSON the service sent. A new webhook gets its own secret. Only a person who manages DuckDock may: a delivery spends on its own.',
  input: z.object(startFields),
  run: (input, actor) => {
    manage(actor);
    checkStartRoute(input);
    if (input.id && reach(input.id).project_id !== input.project_id) throw new CommandError('not_found', m().webhookMissing);
    const saved = putWebhook({ id: input.id, project_id: input.project_id, name: input.name, title: input.title, description: input.description, pipeline_id: input.pipeline_id ?? null, agent_id: input.agent_id ?? null, ...(input.id ? {} : { secret: seal(freshSecret()) }) });
    return shownWebhook(saved);
  },
});

export const webhookSecret = define({
  name: 'webhook.secret',
  lead: 'never',
  effect: 'read',
  description: 'The secret of an inbound webhook, to paste into the service that sends to it.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => { manage(actor); return { secret: open(reach(id).secret) }; },
});

export const webhookRotate = define({
  name: 'webhook.rotate',
  lead: 'never',
  effect: 'write',
  description: 'Give an inbound webhook a new secret. Deliveries signed with the old one are refused from now on.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => {
    manage(actor);
    const secret = freshSecret();
    putWebhook({ ...reach(id), secret: seal(secret) });
    return { secret };
  },
});

export const webhookRemove = define({
  name: 'webhook.remove',
  effect: 'destructive',
  description: 'Revoke an inbound webhook: its address stops answering at once. The tasks it already created stay.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => { manage(actor); deleteWebhook(reach(id).id); return { ok: true }; },
});

export type Delivered = { ok: true; task_id: string } | { ok: false; why: WebhookRefusal | 'missing' };
const payloadOf = (body: string): Record<string, unknown> | undefined => readJson(body, z.record(z.string(), z.unknown()));

function refused(hook: Webhook, why: WebhookRefusal, delivery: string, kind: string): Delivered {
  noteHookDelivery({ webhook_id: hook.id, delivery, received: Date.now(), outcome: why, kind, task_id: null }, REFUSED_KEPT, Date.now() - ACCEPTED_KEPT_DAYS * DAY_MS);
  return { ok: false, why };
}

function accept(hook: Webhook, payload: Record<string, unknown>, delivery: string, kind: string): Delivered {
  const kept = noteHookDelivery({ webhook_id: hook.id, delivery, received: Date.now(), outcome: HOOK_ACCEPTED, kind, task_id: null }, REFUSED_KEPT, Date.now() - ACCEPTED_KEPT_DAYS * DAY_MS);
  const taskId = startTask(hook, payload, m().webhookActor(hook.name));
  hookDeliveryTask(kept.id, taskId);
  announce('serviceEvent', { taskId, trigger: hook.name, key: delivery });
  return { ok: true, task_id: taskId };
}

export const webhookDeliver = define({
  name: 'webhook.deliver',
  lead: 'never',
  effect: 'write',
  description: 'Take one delivery an outside service posted to an inbound webhook: check its signature, its time and that it was not seen before, then create and start the task. Only the webhook address calls this.',
  input: z.object({ id: z.string(), body: z.string().max(MAX_WEBHOOK_BODY_BYTES), size: z.number().int().nonnegative(), headers: z.record(z.string(), z.string().max(MAX_HEADER_CHARS)) }),
  run: ({ id, body, size, headers }): Delivered => {
    const hook = getWebhook(id);
    if (!hook) return { ok: false, why: 'missing' };
    if (size > MAX_WEBHOOK_BODY_BYTES) return refused(hook, 'too_large', '', '');
    const verified = verifyDelivery(open(hook.secret), (name) => headers[name], body, Date.now());
    if (!verified.ok) return refused(hook, verified.why, '', '');
    if (hookDeliverySeen(hook.id, verified.delivery)) return refused(hook, 'replayed', verified.delivery, verified.kind);
    const payload = payloadOf(body);
    if (!payload) return refused(hook, 'not_json', verified.delivery, verified.kind);
    return accept(hook, payload, verified.delivery, verified.kind);
  },
});
