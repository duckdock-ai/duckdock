import type { PersonRef } from './command.js';

export interface Lifecycle {
  runOver: { taskId: string; how: 'done' | 'stopped' | 'deleted' };
  taskFailed: { taskId: string; reason: string };
  leadAnswered: { conversationId: string; sender?: PersonRef };
  agentRunOver: { taskId: string; calls: number; readOnly: boolean; learns: boolean; ok: boolean; saved: boolean };
  queueChanged: Record<string, never>;
  waitsForPerson: { taskId: string };
  pullPushed: { site: string; repo: string };
  askAnswered: { askId: string };
}
type Handler<K extends keyof Lifecycle> = (event: Lifecycle[K]) => void;
const handlers: { [K in keyof Lifecycle]: Handler<K>[] } = { runOver: [], taskFailed: [], agentRunOver: [], leadAnswered: [], queueChanged: [], waitsForPerson: [], pullPushed: [], askAnswered: [] };
export const queueChanged = () => announce('queueChanged', {});

export function when<K extends keyof Lifecycle>(name: K, handler: Handler<K>): void {
  handlers[name].push(handler);
}

export function announce<K extends keyof Lifecycle>(name: K, event: Lifecycle[K]): void {
  for (const handler of handlers[name]) {
    try { handler(event); } catch (e) { console.error(`duckdock ${name} handler failed:`, e instanceof Error ? e.message : String(e)); }
  }
}
