import { z } from 'zod';
import { MODEL_ALIASES } from '../../server/src/agents/prices.js';
import { command, read, state, type Instance } from './duckdock.js';
import { InfraError } from './lib/shell.js';
import { SCRIPTED_MODEL } from './lib/scriptedModel.js';

export const RUNTIMES = ['duckdock', 'claude-code', 'codex'] as const;
export type Runtime = (typeof RUNTIMES)[number];
export const runtimeShape = z.enum(RUNTIMES);
export const MODEL_KEY = 'EVAL_ANTHROPIC_API_KEY';
const ANTHROPIC_RUNTIME = 'claude-code';
const LEAD_CONNECTION = 'chat_connection';
const LEAD_MODEL = 'chat_model';
const LEAD_RUNTIME = 'chat_runtime';
const DOUBT_MODEL = 'doubt_model';

export class Skipped extends Error {}

export interface RuntimePlan { runtime: Runtime; model: string; key: string; scriptedUrl: string | null }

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
  const local = (await state(instance)).connections.find((c) => c.runtime === ANTHROPIC_RUNTIME);
  if (!local) throw new InfraError(`no ${ANTHROPIC_RUNTIME} connection in a fresh DuckDock`);
  return { id: await checked(instance, local.id, ANTHROPIC_RUNTIME), own: false };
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

export async function setUpRuntime(instance: Instance, plan: RuntimePlan): Promise<void> {
  const seen = await read(instance, '/api/state', agentsShape);
  if (!seen.runtimes.find((one) => one.id === plan.runtime)?.available) throw new Skipped('DuckDock reports this runtime as not available on this machine');
  if (plan.runtime === 'duckdock' && !plan.scriptedUrl && !plan.key) throw new Skipped(`DuckDock's own runtime calls the model API directly and needs an Anthropic API key in ${MODEL_KEY}`);
  const anthropic = await anthropicConnection(instance, plan);
  const connection = await workerConnection(instance, plan, anthropic.id);
  const model = workerModel(plan);
  for (const agent of seen.agents) await command(instance, 'agent.update', { id: agent.id, runtime: plan.runtime, connection_id: connection, ...(model ? { model } : {}) }, z.unknown());
  const leadConnection = connection !== anthropic.id || anthropic.own ? connection : null;
  await command(instance, 'settings.set', { [LEAD_RUNTIME]: plan.runtime, ...(leadConnection ? { [LEAD_CONNECTION]: leadConnection } : {}), ...(model ? { [LEAD_MODEL]: model, [DOUBT_MODEL]: model } : {}) }, z.unknown());
}
