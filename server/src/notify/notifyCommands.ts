import { z } from 'zod';
import { lastSettledDelivery, notifyStore } from '../db.js';
import { announce } from '../platform/bus.js';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { chatShape, digestShape, notifySettingsOf, quietShape } from '../people/notifySettings.js';
import { NOTIFY_CHANNELS, NOTIFY_KINDS, offers } from '../people/notify.shared.js';
import { viewerFor, chatConnections } from './chatDelivery.js';
import { ownerOf, sendNow } from './deliveries.js';
import { rescheduleDigests } from './digest.js';

const TEST_KIND = 'test';
const chatProblemOf = (person: string): string => { const last = lastSettledDelivery(person); return last?.status === 'failed' ? last.last_error ?? '' : ''; };


const shown = (person: string) => {
  const row = notifyStore.of(person);
  return { ...notifySettingsOf(person), chat_problem: chatProblemOf(person), digest_sent: row?.digest_sent ?? null, chat_connections: chatConnections(viewerFor(person)), kinds_known: NOTIFY_KINDS, channels_known: NOTIFY_CHANNELS };
};

export const notifySettings = define({
  name: 'notify.settings',
  effect: 'read',
  description: 'How the person DuckDock talks to is told about events: for each kind (decision: a task waits for them to accept or decide; question: an agent asks them; stopped: a task was returned or failed; merged: a task finished or was merged; budget: a project passed most or all of its daily token limit; improvement: an improvement of the harness was proposed; digest: the daily summary; permission: an agent outside a task asks to be allowed something and nobody answered at once) the channels inbox (the bell in DuckDock), desktop (a system notification while DuckDock is open in a browser or the app) and chat (a message to a connected chat service). Also quiet hours (desktop and chat stay silent then), the chat target and the daily digest plan.',
  input: z.object({}),
  run: (_input, actor) => shown(ownerOf(actor)),
});

const channelsPatch = z.object({ inbox: z.boolean().optional(), desktop: z.boolean().optional(), chat: z.boolean().optional() });
const kindsPatch = z.partialRecord(z.enum(NOTIFY_KINDS), channelsPatch);

export const notifySave = define({
  name: 'notify.save',
  grants: (input) => input.chat !== undefined,
  effect: 'write',
  description: 'Change how the person is told about events. Give only what changes: kinds (for a kind, the channels to turn on or off, for example {"merged": {"desktop": true}}), quiet (on, from and to as HH:MM in the time of this machine; desktop notifications and chat messages wait silent during them, the inbox still records), chat (connection: the name or id of a connected chat service such as Slack, Telegram or Discord; channel: the channel or chat id to write to; empty strings to stop), digest (on, at as HH:MM when the daily summary is delivered, lead: whether a model writes a short opening paragraph from the facts).',
  input: z.object({ kinds: kindsPatch.optional(), quiet: quietShape.optional(), chat: chatShape.optional(), digest: digestShape.optional() }),
  run: (input, actor) => {
    const person = ownerOf(actor);
    const now = notifySettingsOf(person);
    if (input.chat?.connection && !chatConnections(viewerFor(person)).some((c) => c.id === input.chat?.connection || c.name.toLowerCase() === input.chat?.connection.toLowerCase())) throw new CommandError('invalid', m().notifyChatMissing);
    const kinds = { ...now.kinds };
    for (const kind of NOTIFY_KINDS) {
      const asked = { ...kinds[kind], ...input.kinds?.[kind] };
      kinds[kind] = { inbox: asked.inbox && offers(kind, 'inbox'), desktop: asked.desktop && offers(kind, 'desktop'), chat: asked.chat && offers(kind, 'chat') };
    }
    notifyStore.save(person, {
      kinds: JSON.stringify(kinds),
      ...(input.quiet ? { quiet: JSON.stringify(input.quiet) } : {}),
      ...(input.chat ? { chat: JSON.stringify(input.chat) } : {}),
      ...(input.digest ? { digest: JSON.stringify(input.digest) } : {}),
    });
    if (input.digest) rescheduleDigests();
    announce({ type: 'notices' });
    return shown(person);
  },
});

export const notifyTest = define({
  name: 'notify.test',
  effect: 'write',
  description: 'Send a short test message to the chat target of the person, to see that it arrives. Answers ok, or the problem the chat service gave.',
  input: z.object({}),
  run: async (_input, actor) => {
    const sent = await sendNow({ noticeId: null, person: ownerOf(actor), kind: TEST_KIND, text: m().notifyChatTest });
    if (sent?.status !== 'sent') throw new CommandError('invalid', sent?.last_error ?? m().notifyChatMissing);
    return { ok: true };
  },
});
