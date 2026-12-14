import { z } from 'zod';
import { getProject, type Notice } from '../db.js';
import { HTTP } from '../platform/http.js';
import { heldAt, valueAt } from '../platform/heldValue.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { MACHINE_PERSON } from '../people/notifySettings.js';
import { signedBy } from '../people/people.ee.js';
import type { ChatTarget } from '../people/notify.shared.js';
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

export interface ChatSent { problem: string; again: boolean; externalId: string | null; threadId: string | null }
const failed = (problem: string, again: boolean): ChatSent => ({ problem, again, externalId: null, threadId: null });
const passing = (status: number) => status === 0 || status === HTTP.tooMany || status >= HTTP.failed;

export async function sendToChat(target: ChatTarget, text: string, viewer: string): Promise<ChatSent> {
  const connection = target.connection ? findConnection(target.connection, viewer) : undefined;
  const action = connection && messageOf(connection.service);
  if (!connection || !action) return failed(m().notifyChatMissing, false);
  if (!target.channel) return failed(m().notifyChatNoChannel, false);
  const { path, body } = actionRequest(action, { channel: target.channel, text });
  const method = METHODS.find((one) => one === action.method) ?? 'POST';
  try {
    const reply = await signedRequest({ connection: connection.id, viewer, method, path, ...(body === undefined ? {} : { body }) });
    const answer = readJson(reply.body, z.unknown(), null);
    const agreed = reply.ok && (!action.mustBeTrue || !!heldAt(answer, action.mustBeTrue));
    if (!agreed) return failed(m().notifyChatRefused(connection.name, reply.status, reply.body.slice(0, PROBLEM_CHARS)), passing(reply.status));
    const idAt = (path?: string) => (path ? valueAt(answer, path) || null : null);
    return { problem: '', again: false, externalId: idAt(action.sent?.message), threadId: idAt(action.sent?.thread) };
  } catch (e) {
    return failed(m().notifyChatRefused(connection.name, 0, (e instanceof Error ? e.message : String(e)).slice(0, PROBLEM_CHARS)), true);
  }
}

export function noticeText(notice: Pick<Notice, 'project_id' | 'kind' | 'title' | 'text'>): string {
  const project = getProject(notice.project_id)?.name;
  const head = `${m().noticeKinds[notice.kind] ?? notice.kind}: ${notice.title}`;
  return [project ? `${head} · ${project}` : head, notice.text].filter(Boolean).join('\n');
}
