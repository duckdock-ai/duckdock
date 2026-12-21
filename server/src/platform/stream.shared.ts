import type { Pulse } from '../agents/pulse.shared.js';
import type { ChatQuestion } from '../chat/question.shared.js';
import type { DraftDelta, TurnStatus } from '../chat/turnParts.shared.js';
import type { DraftShown } from './draft.shared.js';
import type { Pointed } from './pointer.shared.js';
import type { PanelView, Section } from './screens.shared.js';
import type { HereAsk, HereLineShown, HereLive } from '../here/here.shared.js';
import type { LocalJob } from '../local/local.shared.js';

export interface StreamEntities { task: unknown; event: unknown; message: unknown; notice: unknown; pipeline: unknown }
export interface Shown { project_id: string; person: string | null; view: PanelView; task: string | null; section?: Section; item?: string }
type Nothing = Record<never, never>;
interface InProject { project_id: string }
interface InConversation { project_id: string; conversation_id: string }
interface InHere { session_id: string }

export type ChangedArea = 'connections' | 'projects';
export interface StreamEvents<E extends StreamEntities> {
  state: { area?: ChangedArea };
  task: { task: E['task'] };
  task_deleted: { id: string };
  event: { event: E['event'] };
  auth: { provider: string };
  memory: InProject & { id?: string; author?: string; version?: number };
  knowledge_index: Nothing;
  charts: { project_id: string };
  map: { project_id: string };
  notice: { notice: E['notice'] };
  notices: Nothing;
  people: Nothing;
  show: Shown;
  point: Pointed;
  draft: DraftShown;
  conversations: InProject;
  chat: { message: E['message'] };
  chat_update: { message: E['message'] };
  chat_busy: InConversation & { busy: boolean };
  chat_queue: InConversation;
  chat_returned: InConversation & { person: string | null; items: { text: string; images: { type: string; data: string }[] }[] };
  chat_aside: InConversation;
  chat_cleared: InProject & { person: string };
  chat_draft: InConversation & { tool: string; pulse: Pulse | null; status: TurnStatus; parts: DraftDelta[] };
  chat_step: InConversation & { line: number; ok: boolean; ms: number };
  chat_question: InConversation & { question: ChatQuestion | null };
  flow_edit: { by: string; pipeline: E['pipeline']; was: E['pipeline'] | null };
  here_line: InHere & { line: HereLineShown };
  here_step: InHere & { line: number; ok: boolean; output: string };
  here_busy: InHere & { busy: boolean };
  here_live: InHere & HereLive;
  here_ask: InHere & { ask: HereAsk | null };
  here_queue: InHere & { queued: string[] };
  here_returned: InHere & { texts: string[] };
  here_session: InHere;
  pulls: Nothing;
  asks: InProject;
  snoozes: Nothing;
  local_job: { job: LocalJob };
  local_job_removed: { id: string };
  improve: InProject;
  local_server: Nothing;
}
export const conversationOf = (event: object): string | null => {
  if ('conversation_id' in event && typeof event.conversation_id === 'string') return event.conversation_id;
  const message = 'message' in event && typeof event.message === 'object' && event.message !== null ? event.message : null;
  return message && 'conversation_id' in message && typeof message.conversation_id === 'string' ? message.conversation_id : null;
};
export type StreamKind = keyof StreamEvents<StreamEntities>;
export type StreamEventOf<E extends StreamEntities, K extends StreamKind> = { type: K } & StreamEvents<E>[K];
export type StreamEvent<E extends StreamEntities> = { [K in StreamKind]: StreamEventOf<E, K> }[StreamKind];
export type StreamHandlers<E extends StreamEntities> = { [K in StreamKind]: (event: StreamEventOf<E, K>) => void };

export function deliver<E extends StreamEntities>(handlers: Partial<StreamHandlers<E>>, event: StreamEvent<E>): void {
  const handle: ((event: never) => void) | undefined = handlers[event.type];
  if (handle) (handle as (event: StreamEvent<E>) => void)(event);
}

const KINDS: Record<StreamKind, true> = {
  state: true, task: true, task_deleted: true, event: true, auth: true, memory: true, knowledge_index: true, charts: true, map: true, notice: true, notices: true, people: true, show: true,
  point: true, draft: true, conversations: true, chat: true, chat_update: true, chat_busy: true, chat_queue: true, chat_returned: true, chat_aside: true, chat_cleared: true, chat_draft: true, chat_step: true, chat_question: true, flow_edit: true, pulls: true,
  here_line: true, here_step: true, here_busy: true, here_live: true, here_ask: true, here_queue: true, here_returned: true, here_session: true, asks: true, snoozes: true, local_job: true, local_job_removed: true, local_server: true, improve: true,
};
export function received<E extends StreamEntities>(data: unknown): StreamEvent<E> | null {
  if (typeof data !== 'object' || data === null || !('type' in data) || typeof data.type !== 'string' || !Object.hasOwn(KINDS, data.type)) return null;
  return data as StreamEvent<E>;
}
