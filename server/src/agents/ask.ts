import { tmpdir } from 'node:os';
import { runtimes } from './adapters/index.js';
import type { AgentRuntime } from './adapters/types.js';
import { directApiOf, DUCKDOCK_RUNTIME, type Answered, type Asked } from './directApi.js';
import { connectionEnv, limitedUntil, modelFor, runtimeRuns } from './connections.js';
import { listModels } from './models.js';
import { spentOf } from './pulse.js';
import type { Pulse } from './pulse.shared.js';
import { endRunRow, getConnection, listConnections, newId, NOTHING_SPENT, startRunRow, type Connection, type RunKind } from '../db.js';
import { m } from '../platform/i18n.js';
import { roleRun } from '../settings/config.js';

export type { Answered, Asked } from './directApi.js';
export const askModel = (asked: Asked): Promise<string> => askModelSpent(asked).then((answer) => answer.text);

const CLAUDE_CODE = 'claude-code';
export interface ServicePlace { connection: Connection; runtime: string; model: string }
const working = (c: Connection) => c.ok === 1 && !limitedUntil(c);
const fallbackConnection = (): Connection | undefined => {
  const all = listConnections();
  return getConnection(roleRun('lead').connectionId ?? '') ?? all.find(working) ?? all.find((c) => c.ok === 1) ?? all[0];
};

const listed = async (connection: Connection, wanted: string | undefined): Promise<boolean> =>
  !!wanted && (await listModels(connection.runtime, connection.id)).some((model) => model.id === wanted);

export async function placeService({ connectionId, model }: Pick<Asked, 'connectionId' | 'model'>): Promise<ServicePlace> {
  const connection = getConnection(connectionId ?? '') ?? fallbackConnection();
  if (!connection) throw new Error(m().noModelConnection);
  const api = directApiOf(connection);
  if (!api) return { connection, runtime: connection.runtime, model: model ?? '' };
  if (await listed(connection, model)) return { connection, runtime: DUCKDOCK_RUNTIME, model: model ?? '' };
  if (connection.runtime === CLAUDE_CODE && await runtimeRuns(CLAUDE_CODE)) return { connection, runtime: CLAUDE_CODE, model: model ?? '' };
  return { connection, runtime: DUCKDOCK_RUNTIME, model: (await api.listed(connection))[0]?.id ?? '' };
}

const ONE_TURN = 1;
async function throughRuntime(runtime: AgentRuntime, connection: Connection, { system, prompt, model }: Asked): Promise<Answered> {
  let text = '';
  let pulse: Pulse | null = null;
  const spec = {
    cwd: tmpdir(), connectionId: connection.id, prompt, systemPrompt: system, base: 'none' as const, model: model ? modelFor(connection, model) : '',
    maxTurns: ONE_TURN, sessionId: null, keep: false, abort: new AbortController(), env: runtime.ownTools ? {} : connectionEnv(connection),
    tools: {}, builtins: [], readsOnly: true, guard: () => ({ allow: false, reason: m().deniedByPolicy }),
  };
  for await (const ev of runtime.start(spec)) {
    if (ev.type === 'message') text = ev.text;
    else if (ev.type === 'pulse') pulse = ev.pulse;
    else if (ev.type === 'finished' && !ev.ok) throw new Error(ev.error ?? m().sessionNoResult);
  }
  const spent = spentOf(pulse);
  if (!text.trim()) throw new Error(m().answerEmpty);
  return { text: text.trim(), spent: { tokens_in: spent.tokens_in, tokens_out: spent.tokens_out } };
}

async function askPlaced({ connection, runtime, model }: ServicePlace, asked: Asked): Promise<Answered> {
  const api = directApiOf(connection);
  if (api && runtime === DUCKDOCK_RUNTIME) {
    const answer = await api.ask(connection, asked, model);
    if (!answer.text) throw new Error(m().answerEmpty);
    return answer;
  }
  const own = runtimes[runtime];
  if (!own) throw new Error(m().unknownRuntime(runtime));
  return throughRuntime(own, connection, { ...asked, model });
}

export async function askModelSpent(asked: Asked): Promise<Answered & ServicePlace> {
  const place = await placeService(asked);
  return { ...(await askPlaced(place, asked)), ...place };
}

export interface ServiceRun { id?: string; kind: RunKind; agent: string; projectId: string; taskId?: string; person?: string | undefined }
export async function askService(run: ServiceRun, asked: Asked, accepted: (answer: Answered) => boolean = () => true): Promise<Answered> {
  const place = await placeService(asked);
  const id = run.id ?? newId();
  startRunRow({ ...run, id, runtime: place.runtime, connectionId: place.connection.id });
  let spent = NOTHING_SPENT;
  let ok = false;
  try {
    const answer = await askPlaced(place, asked);
    spent = answer.spent;
    ok = accepted(answer);
    return answer;
  } finally { endRunRow(id, ok ? 'ok' : 'error', spent); }
}
