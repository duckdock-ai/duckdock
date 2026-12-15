import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { deliver, type StreamHandlers } from '../../../server/src/platform/stream.shared.js';
import { HERE_REFUSE, stepOf, type HereAsk, type HereLineShown } from '../../../server/src/here/here.shared.js';
import { listen, type Entities, type Event, type Listening } from '../chat/client.js';
import { release } from '../lib/version.js';
import { w } from '../chat/words.js';
import { here, type Opening } from './client.js';
import { optionLabel } from './view.js';

export const ACP_VERSION = 1;
const RPC = { parse: -32700, invalid: -32600, method: -32601, params: -32602, internal: -32603 } as const;
const SAID = new Set(['agent', 'review', 'system']);
const KINDS: Record<string, string> = { Read: 'read', Write: 'edit', Edit: 'edit', MultiEdit: 'edit', ApplyPatch: 'edit', Bash: 'execute', BashSession: 'execute', check: 'execute', Grep: 'search', Glob: 'search', WebFetch: 'fetch', WebSearch: 'fetch' };
const OPTION_KINDS: Record<string, string> = { once: 'allow_once', session: 'allow_always', project: 'allow_always', always: 'allow_always', refuse: 'reject_once' };
const MAX_TITLE_CHARS = 120;

type Id = string | number;
type StopReason = 'end_turn' | 'cancelled';
export type AcpOptions = Pick<Opening, 'runtime' | 'model'>;
interface Turn { started: boolean; cancelled: boolean; done: (stop: StopReason) => void }
interface Session { id: string; turn: Turn | null; open: string | null }

const Message = z.object({ jsonrpc: z.literal('2.0'), id: z.union([z.string(), z.number()]).optional(), method: z.string().optional(), params: z.unknown().optional(), result: z.unknown().optional(), error: z.unknown().optional() });
const Initialize = z.object({ protocolVersion: z.number().int() });
const NewSession = z.object({ cwd: z.string().min(1).refine(isAbsolute), mcpServers: z.array(z.unknown()).default([]) });
const Block = z.object({ type: z.string(), text: z.string().optional(), uri: z.string().optional(), name: z.string().optional(), resource: z.object({ uri: z.string(), text: z.string().optional() }).optional() });
const Prompt = z.object({ sessionId: z.string(), prompt: z.array(Block) });
const SessionOnly = z.object({ sessionId: z.string() });
const Outcome = z.object({ outcome: z.object({ outcome: z.string(), optionId: z.string().optional() }) });

class RpcError extends Error {
  constructor(readonly code: number, message: string) { super(message); }
}

function textOf(blocks: z.infer<typeof Block>[]): string {
  return blocks.flatMap((block) => {
    if (block.type === 'text' && block.text) return [block.text];
    if (block.type === 'resource_link' && block.uri) return [block.uri];
    if (block.type === 'resource' && block.resource) return [`${block.resource.uri}\n${block.resource.text ?? ''}`];
    return [];
  }).join('\n\n').trim();
}

const pathOf = (input: Record<string, unknown>): string | null => {
  const path = input.file_path ?? input.path;
  return typeof path === 'string' && path.startsWith('/') ? path : null;
};
const titleOf = (name: string, input: Record<string, unknown>) => `${name} ${pathOf(input) ?? (typeof input.command === 'string' ? input.command : '')}`.trim().slice(0, MAX_TITLE_CHARS);
const kindOf = (name: string) => KINDS[name] ?? 'other';

export interface AcpAgent { receive(line: string): Promise<void>; close(): void }

export function acpAgent(write: (message: object) => void, options: AcpOptions): AcpAgent {
  const sessions = new Map<string, Session>();
  const waiting = new Map<Id, (result: unknown) => void>();
  let asked = 0;
  let listening: Listening | null = null;
  const update = (sessionId: string, body: Record<string, unknown>) => write({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: body } });
  const ask = (method: string, params: object) => new Promise<unknown>((resolve) => { asked += 1; const id = `duckdock-${asked}`; waiting.set(id, resolve); write({ jsonrpc: '2.0', id, method, params }); });

  function lineSaid(sessionId: string, line: HereLineShown) {
    if (SAID.has(line.role) && line.text) { update(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: line.role === 'agent' ? line.text : `${line.text}\n` } }); return; }
    const step = line.role === 'step' ? stepOf(line.detail) : null;
    if (!step) return;
    const path = pathOf(step.input);
    const session = sessions.get(sessionId);
    if (session) session.open = step.ok === null ? String(line.id) : null;
    update(sessionId, { sessionUpdate: 'tool_call', toolCallId: String(line.id), title: titleOf(step.name, step.input), kind: kindOf(step.name), status: step.ok === null ? 'in_progress' : step.ok ? 'completed' : 'failed', rawInput: step.input, ...(path ? { locations: [{ path }] } : {}) });
  }

  function stepEnded(sessionId: string, toolCallId: string, ok: boolean, output: string) {
    const session = sessions.get(sessionId);
    if (session?.open === toolCallId) session.open = null;
    update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId, status: ok ? 'completed' : 'failed', content: output ? [{ type: 'content', content: { type: 'text', text: output } }] : [] });
  }

  async function permission(sessionId: string, hereAsk: HereAsk) {
    const options = hereAsk.options.map((option) => ({ optionId: option, name: optionLabel(hereAsk, option), kind: OPTION_KINDS[option] ?? 'allow_once' }));
    const toolCall = { toolCallId: sessions.get(sessionId)?.open ?? `ask-${hereAsk.id}`, title: `${hereAsk.tool} ${hereAsk.subject}`.trim().slice(0, MAX_TITLE_CHARS), kind: kindOf(hereAsk.tool), status: 'pending', rawInput: hereAsk.input };
    const answered = Outcome.safeParse(await ask('session/request_permission', { sessionId, toolCall, options }));
    const chosen = answered.success && answered.data.outcome.outcome === 'selected' ? answered.data.outcome.optionId : undefined;
    await here.answer(hereAsk.id, chosen && hereAsk.options.includes(chosen) ? chosen : HERE_REFUSE, '').catch(() => undefined);
  }

  function busy(sessionId: string, now: boolean) {
    const turn = sessions.get(sessionId)?.turn;
    if (!turn) return;
    if (now) { turn.started = true; return; }
    if (turn.started) turn.done(turn.cancelled ? 'cancelled' : 'end_turn');
  }

  const mine = (id: string) => sessions.has(id);
  const handlers: Partial<StreamHandlers<Entities>> = {
    here_line: ({ session_id: id, line }) => { if (mine(id)) lineSaid(id, line); },
    here_step: ({ session_id: id, line, ok, output }) => { if (mine(id)) stepEnded(id, String(line), ok, output); },
    here_busy: ({ session_id: id, busy: now }) => { if (mine(id)) busy(id, now); },
    here_ask: ({ session_id: id, ask: hereAsk }) => { if (mine(id) && hereAsk) void permission(id, hereAsk); },
  };

  function linked(): Promise<void> {
    if (listening) return Promise.resolve();
    return new Promise((resolve) => { listening = listen((event: Event) => deliver(handlers, event), (up) => { if (up) resolve(); }); });
  }

  const sessionOf = (id: string): Session => { const found = sessions.get(id); if (!found) throw new RpcError(RPC.params, w().acp.noSession(id)); return found; };

  const methods: Record<string, (params: unknown) => Promise<unknown>> = {
    initialize: async (params) => {
      Initialize.parse(params);
      return { protocolVersion: ACP_VERSION, agentCapabilities: { loadSession: false, promptCapabilities: { image: false, audio: false, embeddedContext: true }, mcpCapabilities: { http: false, sse: false } }, agentInfo: { name: 'duckdock', title: 'DuckDock', version: release() }, authMethods: [] };
    },
    authenticate: async () => ({}),
    'session/new': async (params) => {
      const { cwd } = NewSession.parse(params);
      await linked();
      const now = await here.open({ folder: cwd, continue: false, ...options });
      sessions.set(now.session.id, { id: now.session.id, turn: null, open: null });
      return { sessionId: now.session.id };
    },
    'session/prompt': async (params) => {
      const given = Prompt.parse(params);
      const session = sessionOf(given.sessionId);
      if (session.turn) throw new RpcError(RPC.invalid, w().acp.busy);
      const text = textOf(given.prompt);
      if (!text) return { stopReason: 'end_turn' };
      const stop = await new Promise<StopReason>((resolve, reject) => {
        session.turn = { started: false, cancelled: false, done: resolve };
        here.send(session.id, text, false).catch(reject);
      }).finally(() => { session.turn = null; });
      return { stopReason: stop };
    },
  };

  const notifications: Record<string, (params: unknown) => void> = {
    'session/cancel': (params) => {
      const session = sessions.get(SessionOnly.parse(params).sessionId);
      if (!session?.turn) return;
      session.turn.cancelled = true;
      if (!session.turn.started) { session.turn.done('cancelled'); return; }
      void here.stop(session.id).catch(() => undefined);
    },
  };

  async function call(id: Id, method: string, params: unknown) {
    const handler = methods[method];
    if (!handler) { write({ jsonrpc: '2.0', id, error: { code: RPC.method, message: w().acp.unknownMethod(method) } }); return; }
    try { write({ jsonrpc: '2.0', id, result: await handler(params) }); }
    catch (e) {
      const code = e instanceof RpcError ? e.code : e instanceof z.ZodError ? RPC.params : RPC.internal;
      write({ jsonrpc: '2.0', id, error: { code, message: e instanceof Error ? e.message : String(e) } });
    }
  }

  async function receive(line: string) {
    if (!line.trim()) return;
    let raw: unknown;
    try { raw = JSON.parse(line); } catch { write({ jsonrpc: '2.0', id: null, error: { code: RPC.parse, message: w().acp.notJson } }); return; }
    const message = Message.safeParse(raw);
    if (!message.success) { write({ jsonrpc: '2.0', id: null, error: { code: RPC.invalid, message: w().acp.notRpc } }); return; }
    const { id, method, params, result } = message.data;
    if (method && id !== undefined) { await call(id, method, params); return; }
    if (method) { notifications[method]?.(params); return; }
    if (id !== undefined) { waiting.get(id)?.(result ?? null); waiting.delete(id); }
  }

  return { receive, close: () => { listening?.stop(); } };
}
