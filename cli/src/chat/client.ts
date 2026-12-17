import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { received, type StreamEvent } from '../../../server/src/platform/stream.shared.js';
import type { ChatQuestion } from '../../../server/src/chat/question.shared.js';
import type { Pulse } from '../../../server/src/agents/pulse.shared.js';
import type { LiveTurn } from '../../../server/src/chat/turnParts.shared.js';
import type { DraftShown } from '../../../server/src/platform/draft.shared.js';
import type { ProjectState, StateWork } from '../../../server/src/notify/projectState.shared.js';
import { serverUrl } from '../lib/env.js';
import { api, headers } from '../lib/http.js';

export interface Line { id: number; project_id: string; ts: number; role: string; text: string; conversation_id: string }
export interface Queued { id: string; text: string; images: string[]; sender: string }
export interface ChatNow { messages: Line[]; busy: boolean; question: ChatQuestion | null; queued: Queued[]; conversation: string; live?: LiveTurn }
export interface Entities { task: unknown; event: unknown; message: Line; notice: unknown; pipeline: unknown }
export type Event = StreamEvent<Entities>;
export type { ChatQuestion, Pulse, DraftShown, StateWork };

export interface Task { id: string; project_id: string; title: string; status: string; status_id: string; kind?: string; author?: string; archived?: number | null; waiting: { kind: string; people: string[] } | null; ahead?: { name: string }[] }
export interface Project { id: string; name: string; repo_path: string; slots: number; base_branch: string }
export interface Connection { id: string; name: string; runtime?: string; provider?: string; status?: string }
export interface State { projects: Project[]; tasks: Task[]; chat_model: string; language: string; connections?: Connection[] }
export interface ModelOption { id: string; name: string; description: string; standard?: boolean }
export interface Conversation { id: string; mode: string; mine: boolean; context: { percentage: number; model: string } | null }

export const taskShape = z.object({
  id: z.string(), project_id: z.string(), title: z.string(), status: z.string(), status_id: z.string(), kind: z.string().optional(), author: z.string().optional(),
  archived: z.number().nullable().optional(), waiting: z.object({ kind: z.string(), people: z.array(z.string()) }).nullable(), ahead: z.array(z.object({ name: z.string() })).optional(),
});

const RECONNECT_MS = 2000;
const STREAM_PATH = '/api/stream';
const DATA = 'data:';
const json = z.string().transform((raw, ctx) => { try { return JSON.parse(raw) as unknown; } catch { ctx.addIssue({ code: 'custom', message: 'not JSON' }); return z.NEVER; } });

const inThread = (thread: string | undefined) => (thread ? { conversation_id: thread } : {});
const chatPath = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/chat`;

export const chat = {
  now: (projectId: string) => api<ChatNow>(chatPath(projectId)),
  send: (projectId: string, text: string, now: boolean) => api(chatPath(projectId), 'POST', { text, now, request_id: randomUUID() }),
  sendQueuedNow: (projectId: string, id: string) => api(`${chatPath(projectId)}/queue/${encodeURIComponent(id)}/now`, 'POST', {}),
  stop: (projectId: string, thread?: string) => api(`${chatPath(projectId)}/stop`, 'POST', inThread(thread)),
  clear: (projectId: string) => api(chatPath(projectId), 'DELETE'),
  answer: (projectId: string, id: string, answers: Record<string, string>, thread?: string) => api(`${chatPath(projectId)}/answer`, 'POST', { id, answers, ...inThread(thread) }),
  dismiss: (projectId: string, id: string, thread?: string) => api(`${chatPath(projectId)}/dismiss`, 'POST', { id, ...inThread(thread) }),
  runProposal: (projectId: string, messageId: number) => api(`${chatPath(projectId)}/proposals/${messageId}/run`, 'POST', {}),
  thread: (taskId: string) => api<Partial<ChatNow> & { messages: Line[]; conversation: string }>(`/tasks/${encodeURIComponent(taskId)}/thread`),
  talk: (taskId: string, text: string) => api<{ to: 'agent' | 'lead'; conversation_id: string | null }>(`/tasks/${encodeURIComponent(taskId)}/talk`, 'POST', { text, request_id: randomUUID() }),
  decide: (projectId: string, messageId: number, option: number) => api(`${chatPath(projectId)}/decide`, 'POST', { message_id: messageId, option }),
  saveDraft: (projectId: string, id: string) => api(`/projects/${encodeURIComponent(projectId)}/drafts/${encodeURIComponent(id)}/save`, 'POST', {}),
  discardDraft: (projectId: string, id: string) => api(`/projects/${encodeURIComponent(projectId)}/drafts/${encodeURIComponent(id)}/discard`, 'POST', {}),
  conversations: (projectId: string) => api<{ current: string; list: Conversation[] }>(`/projects/${encodeURIComponent(projectId)}/conversations`),
  setMode: (conversationId: string, mode: string) => api(`/conversations/${encodeURIComponent(conversationId)}`, 'PATCH', { mode }),
};

export const state = () => api<State>('/state');
export const models = () => api<ModelOption[]>('/chat/models');
export const runCommand = <T>(name: string, input: Record<string, unknown>) => api<{ output: T }>(`/commands/${encodeURIComponent(name)}`, 'POST', input).then((r) => r.output);
export const language = () => api<{ language: string }>('/session').then((s) => s.language, () => '');
export const signedPerson = () => api<{ person: { id: string } | null }>('/session').then((s) => s.person?.id ?? null, () => null);
const workOf = ({ counts, epics, loose, running, waiting, stuck }: ProjectState): StateWork | null => (counts && epics && loose && running && waiting && stuck ? { counts, epics, loose, running, waiting, stuck } : null);
export const projectWork = (projectId: string) => api<ProjectState>(`/projects/${encodeURIComponent(projectId)}/state?parts=work`).then(workOf);

function eventsOf(block: string): Event[] {
  const data = block.split('\n').filter((line) => line.startsWith(DATA)).map((line) => line.slice(DATA.length).trimStart()).join('\n');
  if (!data) return [];
  const parsed = json.safeParse(data);
  const event = parsed.success ? received<Entities>(parsed.data) : null;
  return event ? [event] : [];
}

export interface Listening { stop: () => void }
export function listen(onEvent: (event: Event) => void, onLink: (up: boolean) => void): Listening {
  const abort = new AbortController();
  let stopped = false;
  const once = async () => {
    const res = await fetch(`${serverUrl()}${STREAM_PATH}`, { headers: headers(), signal: abort.signal });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    onLink(true);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let held = '';
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      held += part.value.replaceAll('\r\n', '\n');
      const blocks = held.split('\n\n');
      held = blocks.pop() ?? '';
      for (const block of blocks) for (const event of eventsOf(block)) onEvent(event);
    }
  };
  const loop = async () => {
    while (!stopped) {
      await once().catch(() => undefined);
      if (stopped) return;
      onLink(false);
      await new Promise((resolve) => setTimeout(resolve, RECONNECT_MS));
    }
  };
  void loop();
  return { stop: () => { stopped = true; abort.abort(); } };
}
