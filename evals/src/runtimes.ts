import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { MODEL_ALIASES } from '../../server/src/agents/prices.js';
import { command, read, type Instance } from './duckdock.js';
import { InfraError } from './lib/shell.js';
import { SCRIPTED_MODEL } from './lib/scriptedModel.js';

export const RUNTIMES = ['duckdock', 'claude-code', 'codex', 'openai-compatible', 'connection'] as const;
export type Runtime = (typeof RUNTIMES)[number];
export const runtimeShape = z.enum(RUNTIMES);
export const MODEL_KEY = 'EVAL_ANTHROPIC_API_KEY';
export const OPENAI_KEY = 'EVAL_OPENAI_API_KEY';
export const CONNECTION_FILE = 'EVAL_CONNECTION';
export const CONNECTION_SECRET = 'EVAL_CONNECTION_SECRET';
const OWN_CONNECTION = 'connection';
export const BATTERY_RUNTIMES: readonly Runtime[] = RUNTIMES.filter((runtime) => runtime !== OWN_CONNECTION);
const OPENAI_COMPATIBLE = 'openai-compatible';
const OWN_RUNTIME = 'duckdock';
const ANTHROPIC_RUNTIME = 'claude-code';
const LEAD_CONNECTION = 'chat_connection';
const LEAD_MODEL = 'chat_model';
const LEAD_RUNTIME = 'chat_runtime';
const DOUBT_MODEL = 'service_doubt_model';

export class Skipped extends Error {}

const connectionShape = z.object({ name: z.string(), runtime: z.string(), auth: z.string(), provider: z.string().default(''), base_url: z.string().default(''), models: z.string().default(''), agent_runtime: z.string() });
export type ConnectionPlan = z.infer<typeof connectionShape> & { secret: string };

export function connectionPlan(): ConnectionPlan | null {
  const file = process.env[CONNECTION_FILE];
  if (!file) return null;
  return { ...connectionShape.parse(JSON.parse(readFileSync(file, 'utf8'))), secret: process.env[CONNECTION_SECRET] ?? '' };
}

export interface RuntimePlan { runtime: Runtime; model: string; key: string; scriptedUrl: string | null; baseUrl: string; openaiKey: string; connection: ConnectionPlan | null }

const agentsShape = z.object({ agents: z.array(z.object({ id: z.string(), name: z.string() })), runtimes: z.array(z.object({ id: z.string(), available: z.boolean() })) });
const made = z.object({ id: z.string() });
const checkedShape = z.object({ ok: z.boolean(), detail: z.string() });

async function checked(instance: Instance, id: string, what: string): Promise<string> {
  const outcome = await command(instance, 'connection.check', { id }, checkedShape);
  if (!outcome.ok) throw new InfraError(`${what} connection check failed: ${outcome.detail}`);
  return id;
}

async function anthropicConnection(instance: Instance, plan: RuntimePlan): Promise<{ id: string; own: boolean }> {
  if (plan.scriptedUrl) {
    const { id } = await command(instance, 'connection.create', { name: 'Scripted model', runtime: ANTHROPIC_RUNTIME, auth: 'endpoint', base_url: plan.scriptedUrl, models: SCRIPTED_MODEL }, made);
    return { id: await checked(instance, id, 'scripted model'), own: true };
  }
  if (plan.key) {
    const { id } = await command(instance, 'connection.create', { name: 'Eval API key', runtime: ANTHROPIC_RUNTIME, auth: 'api_key', secret: plan.key }, made);
    return { id: await checked(instance, id, 'API key'), own: true };
  }
  const { id } = await command(instance, 'connection.create', { name: 'Claude Code login', runtime: ANTHROPIC_RUNTIME, auth: 'local' }, made);
  return { id: await checked(instance, id, ANTHROPIC_RUNTIME), own: true };
}

async function openaiConnection(instance: Instance, plan: RuntimePlan): Promise<string> {
  const { id } = await command(instance, 'connection.create', { name: 'Eval OpenAI-compatible', runtime: OWN_RUNTIME, provider: OPENAI_COMPATIBLE, auth: 'endpoint', base_url: plan.baseUrl, models: plan.model, ...(plan.openaiKey ? { secret: plan.openaiKey } : {}) }, made);
  return checked(instance, id, OPENAI_COMPATIBLE);
}

async function openaiCompatible(instance: Instance, plan: RuntimePlan, agents: z.infer<typeof agentsShape>['agents']): Promise<void> {
  if (!plan.baseUrl) throw new Skipped(`the ${OPENAI_COMPATIBLE} runtime needs --base-url, the address of the server, and --model; the key, when the server asks for one, is read from ${OPENAI_KEY}`);
  if (!plan.model) throw new Skipped(`the ${OPENAI_COMPATIBLE} runtime needs --model, a model id the server at ${plan.baseUrl} serves`);
  const connection = await openaiConnection(instance, plan);
  for (const agent of agents) await command(instance, 'agent.update', { id: agent.id, runtime: OWN_RUNTIME, connection_id: connection, model: plan.model }, z.unknown());
  await command(instance, 'settings.set', { [LEAD_RUNTIME]: OWN_RUNTIME, [LEAD_CONNECTION]: connection, [LEAD_MODEL]: plan.model, [DOUBT_MODEL]: plan.model }, z.unknown());
}

async function workerConnection(instance: Instance, plan: RuntimePlan, anthropic: string): Promise<string> {
  if (plan.runtime !== 'codex') return anthropic;
  const { id } = await command(instance, 'connection.create', { name: 'Codex', runtime: 'codex' }, made);
  return checked(instance, id, 'codex');
}

function workerModel(plan: RuntimePlan): string {
  if (plan.scriptedUrl) return SCRIPTED_MODEL;
  if (plan.runtime === 'codex') return '';
  if (plan.runtime === 'duckdock') return MODEL_ALIASES[plan.model] ?? plan.model;
  return plan.model;
}

async function ownConnection(instance: Instance, plan: RuntimePlan, agents: z.infer<typeof agentsShape>['agents']): Promise<void> {
  const given = plan.connection;
  if (!given) throw new Skipped(`the ${OWN_CONNECTION} runtime needs ${CONNECTION_FILE}, a file with the connection to copy, and its secret in ${CONNECTION_SECRET} when it has one`);
  const { secret, agent_runtime: runtime, ...fields } = given;
  const { id } = await command(instance, 'connection.create', { ...fields, ...(secret ? { secret } : {}) }, made);
  await checked(instance, id, given.name);
  for (const agent of agents) await command(instance, 'agent.update', { id: agent.id, runtime, connection_id: id, ...(plan.model ? { model: plan.model } : {}) }, z.unknown());
  await command(instance, 'settings.set', { [LEAD_RUNTIME]: runtime, [LEAD_CONNECTION]: id, ...(plan.model ? { [LEAD_MODEL]: plan.model, [DOUBT_MODEL]: plan.model } : {}) }, z.unknown());
}

export async function setUpRuntime(instance: Instance, plan: RuntimePlan): Promise<void> {
  const seen = await read(instance, '/api/state', agentsShape);
  if (plan.runtime === OWN_CONNECTION) return ownConnection(instance, plan, seen.agents);
  if (plan.runtime === OPENAI_COMPATIBLE) return openaiCompatible(instance, plan, seen.agents);
  if (!seen.runtimes.find((one) => one.id === plan.runtime)?.available) throw new Skipped('DuckDock reports this runtime as not available on this machine');
  if (plan.runtime === 'duckdock' && !plan.scriptedUrl && !plan.key) throw new Skipped(`DuckDock's own runtime calls the model API directly and needs an Anthropic API key in ${MODEL_KEY}`);
  const anthropic = await anthropicConnection(instance, plan);
  const connection = await workerConnection(instance, plan, anthropic.id);
  const model = workerModel(plan);
  for (const agent of seen.agents) await command(instance, 'agent.update', { id: agent.id, runtime: plan.runtime, connection_id: connection, ...(model ? { model } : {}) }, z.unknown());
  const leadConnection = connection !== anthropic.id || anthropic.own ? connection : null;
  await command(instance, 'settings.set', { [LEAD_RUNTIME]: plan.runtime, ...(leadConnection ? { [LEAD_CONNECTION]: leadConnection } : {}), ...(model ? { [LEAD_MODEL]: model, [DOUBT_MODEL]: model } : {}) }, z.unknown());
}
