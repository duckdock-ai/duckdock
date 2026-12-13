import { z } from 'zod';
import { getProject, notifyStore, type Notice } from '../db.js';
import { onAnnounced } from '../platform/bus.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { MACHINE_PERSON, notifySettingsOf, recipientsOf } from '../people/notifySettings.js';
import { signedBy } from '../people/people.ee.js';
import { sounds, type ChatTarget } from '../people/notify.shared.js';
import { actionRequest } from '../services/actionRequest.js';
import { METHODS, signedRequest } from '../services/serviceCommands.js';
import { findConnection, visibleConnections } from '../services/connectionOwner.js';
import { actionOf, serviceSpec } from '../services/serviceRegistry.js';

const MESSAGE_ACTION = { product: undefined, id: 'message' };
const PROBLEM_CHARS = 300;
const NEEDED_FIELDS = ['channel', 'text'];

const messageOf = (service: string) => {
  const action = serviceSpec(service)?.category === 'chat' ? actionOf(service, MESSAGE_ACTION) : undefined;
  return action && NEEDED_FIELDS.every((id) => action.fields.some((f) => f.id === id)) ? action : undefined;
};

export const viewerFor = (person: string): string => (person === MACHINE_PERSON ? signedBy() : person);

export const chatConnections = (viewer: string) => visibleConnections(viewer).filter((c) => messageOf(c.service)).map((c) => ({ id: c.id, name: c.name, service: c.service }));

export async function sendToChat(target: ChatTarget, text: string, viewer: string): Promise<string> {
  const connection = target.connection ? findConnection(target.connection, viewer) : undefined;
  const action = connection && messageOf(connection.service);
  if (!connection || !action) return m().notifyChatMissing;
  if (!target.channel) return m().notifyChatNoChannel;
  const { path, body } = actionRequest(action, { channel: target.channel, text });
  const method = METHODS.find((one) => one === action.method) ?? 'POST';
  try {
    const reply = await signedRequest({ connection: connection.id, viewer, method, path, ...(body === undefined ? {} : { body }) });
    const agreed = reply.ok && (!action.mustBeTrue || !!readJson(reply.body, z.record(z.string(), z.unknown()), {})[action.mustBeTrue]);
    return agreed ? '' : m().notifyChatRefused(connection.name, reply.status, reply.body.slice(0, PROBLEM_CHARS));
  } catch (e) {
    return m().notifyChatRefused(connection.name, 0, (e instanceof Error ? e.message : String(e)).slice(0, PROBLEM_CHARS));
  }
}

export async function chatTo(person: string, text: string): Promise<string> {
  const problem = await sendToChat(notifySettingsOf(person).chat, text, viewerFor(person));
  if (problem !== (notifyStore.of(person)?.chat_problem ?? '')) notifyStore.save(person, { chat_problem: problem });
  return problem;
}

export function noticeText(notice: Pick<Notice, 'project_id' | 'kind' | 'title' | 'text'>): string {
  const project = getProject(notice.project_id)?.name;
  const head = `${m().noticeKinds[notice.kind] ?? notice.kind}: ${notice.title}`;
  return [project ? `${head} · ${project}` : head, notice.text].filter(Boolean).join('\n');
}

function deliver(notice: Notice) {
  if (notice.closed || notice.kind === 'digest') return;
  const now = new Date(notice.created);
  for (const person of recipientsOf(notice.people)) {
    if (!sounds(notifySettingsOf(person), notice.kind, 'chat', now)) continue;
    void chatTo(person, noticeText(notice));
  }
}

export const watchChatDelivery = () => onAnnounced({ notice: ({ notice }) => deliver(notice) });
