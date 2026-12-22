import { tmpdir } from 'node:os';
import { runtimes } from './adapters/index.js';
import type { AgentRuntime } from './adapters/types.js';
import { directApiOf, DUCKDOCK_RUNTIME, type Answered, type Asked } from './directApi.js';
import { SERVICE_ANSWER_TOKENS } from './sdkApi.js';
import { connectionEnv, limitedUntil, modelFor, runtimeRuns } from './connections.js';
import { listModels } from './models.js';
import { pulseSpent } from './runSpend.js';
import { catalogPrice, pricedOf, servedHere, type Priced } from './prices.js';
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

const costOf = (model: string) => { const price = catalogPrice(model); return price ? price.input + price.output : Number.POSITIVE_INFINITY; };
export const cheapestOf = (models: string[]): string => models.reduce((best, model) => (costOf(model) < costOf(best) ? model : best), models[0] ?? '');
export async function placeService({ connectionId, model }: Pick<Asked, 'connectionId' | 'model'>): Promise<ServicePlace> {
  const connection = getConnection(connectionId ?? '') ?? fallbackConnection();
  if (!connection) throw new Error(m().noModelConnection);
  const api = directApiOf(connection);
  if (!api) return { connection, runtime: connection.runtime, model: model ?? '' };
  if (await listed(connection, model)) return { connection, runtime: DUCKDOCK_RUNTIME, model: model ?? '' };
  if (connection.runtime === CLAUDE_CODE && await runtimeRuns(CLAUDE_CODE)) return { connection, runtime: CLAUDE_CODE, model: model ?? '' };
  return { connection, runtime: DUCKDOCK_RUNTIME, model: cheapestOf((await api.listed(connection)).map((one) => one.id)) };
}

const ONE_TURN = 1;
export interface PricedAnswer { text: string; spent: Priced; model: string }
const pricedAnswer = (answer: Answered, model: string, connection: Connection): PricedAnswer => ({ text: answer.text, spent: pricedOf(model, answer.spent, servedHere(connection)), model });

async function throughRuntime(runtime: AgentRuntime, connection: Connection, { system, prompt, model, images }: Asked): Promise<PricedAnswer> {
  let text = '';
  let answeredBy = model ? modelFor(connection, model) : '';
  let pulse: Pulse | null = null;
  const spec = {
    cwd: tmpdir(), connectionId: connection.id, prompt, ...(images?.length ? { images } : {}), systemPrompt: system, base: 'none' as const, model: model ? modelFor(connection, model) : '',
    maxTurns: ONE_TURN, maxOutput: SERVICE_ANSWER_TOKENS, sessionId: null, keep: false, abort: new AbortController(), env: runtime.ownTools ? {} : connectionEnv(connection),
    tools: {}, builtins: [], readsOnly: true, guard: () => ({ allow: false, reason: m().deniedByPolicy }),
  };
  if (images?.length && !runtime.meets('pictures')) throw new Error(m().picturesNotSeen(runtime.label));
  for await (const ev of runtime.start(spec)) {
    if (ev.type === 'started' && ev.model) answeredBy = ev.model;
    else if (ev.type === 'message') text = ev.text;
    else if (ev.type === 'pulse') pulse = ev.pulse;
    else if (ev.type === 'finished' && !ev.ok) throw new Error(ev.error ?? m().sessionNoResult);
  }
  if (!text.trim()) throw new Error(m().answerEmpty);
  return pricedAnswer({ text: text.trim(), spent: pulseSpent(pulse) }, answeredBy, connection);
}

async function askPlaced({ connection, runtime, model }: ServicePlace, asked: Asked): Promise<PricedAnswer> {
  const api = directApiOf(connection);
  if (api && runtime === DUCKDOCK_RUNTIME) {
    const answer = await api.ask(connection, asked, model);
    if (!answer.text) throw new Error(m().answerEmpty);
    return pricedAnswer(answer, model, connection);
  }
  const own = runtimes[runtime];
  if (!own) throw new Error(m().unknownRuntime(runtime));
  return throughRuntime(own, connection, { ...asked, model });
}

export async function askModelSpent(asked: Asked): Promise<PricedAnswer & ServicePlace> {
  const place = await placeService(asked);
  return { ...place, ...(await askPlaced(place, asked)) };
}

export interface ServiceRun { id?: string; kind: RunKind; agent: string; projectId: string; taskId?: string; person?: string | undefined }
export async function askService(run: ServiceRun, asked: Asked, accepted: (answer: PricedAnswer) => boolean = () => true): Promise<PricedAnswer> {
  const place = await placeService(asked);
  const id = run.id ?? newId();
  startRunRow({ ...run, id, runtime: place.runtime, model: place.model, connectionId: place.connection.id });
  let spent: Priced = pricedOf(place.model, NOTHING_SPENT);
  let model = place.model;
  let ok = false;
  try {
    const answer = await askPlaced(place, asked);
    spent = answer.spent;
    model = answer.model;
    ok = accepted(answer);
    return answer;
  } finally { endRunRow(id, ok ? 'ok' : 'error', spent, model); }
}
