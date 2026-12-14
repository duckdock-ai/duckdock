import { z } from 'zod';
import { checkConnection } from '../agents/connections.js';
import { listConnections, listProjects } from '../db.js';
import { checkEmbedder, embedConnections, embedderNow, findEmbedders, ollamaHere, ollamaModels, suggestedEmbedder } from '../knowledge/embeddings.js';
import { knowledgeVectors } from '../knowledge/indexCommands.js';
import { connectionCreate } from '../agents/connectionCommands.js';
import { DUCKDOCK_RUNTIME, providerSpec } from '../agents/providers.shared.js';
import { accounts } from '../people/auth.js';
import { CommandError, define, mayManage } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { embedderSettings, MODEL_ROLES, setupLater, termsModel } from '../settings/config.js';
import { installCommand, machineSteps } from './programs.js';
import { SETUP_STATE, SETUP_STEPS, type SetupChecked, type SetupFix, type SetupStatus, type SetupStep } from './setup.shared.js';

const NAMES_SHOWN = 3;

async function agentStep(): Promise<SetupStep> {
  const words = m().setup;
  const working = listConnections().find((c) => c.ok);
  if (working) return { id: 'agent', required: true, state: SETUP_STATE.done, title: words.agent, value: working.detail ? `${working.name} · ${working.detail}` : working.name, hint: '', checkable: true };
  const claude = (await accounts()).find((a) => a.provider === 'claude');
  const hint = !claude?.installed ? words.agentInstall : claude.signedIn ? words.agentCheck : words.agentSignIn;
  return { id: 'agent', required: true, state: SETUP_STATE.todo, title: words.agent, value: words.notSet, hint, checkable: listConnections().length > 0 };
}

function projectStep(): SetupStep {
  const words = m().setup;
  const names = listProjects().map((p) => p.name);
  if (!names.length) return { id: 'project', required: true, state: SETUP_STATE.todo, title: words.project, value: words.notSet, hint: words.projectHint, checkable: false };
  const shown = names.slice(0, NAMES_SHOWN).join(', ');
  return { id: 'project', required: true, state: SETUP_STATE.done, title: words.project, value: names.length > NAMES_SHOWN ? words.andMore(shown, names.length - NAMES_SHOWN) : shown, hint: '', checkable: false };
}

const TERMS_DEFAULT = 'haiku';
function termsStep(): SetupStep {
  const words = m().setup;
  const model = termsModel();
  const fix = model ? null : { kind: 'setting' as const, key: MODEL_ROLES.terms.model, value: TERMS_DEFAULT, label: words.termsOn(TERMS_DEFAULT) };
  return { id: 'terms', required: false, state: model ? SETUP_STATE.done : SETUP_STATE.optional, title: words.terms, value: model ? words.onWith(model) : words.off, hint: '', checkable: false, benefit: words.termsBenefit, fix };
}

const OLLAMA_OPENAI = 'ollama-openai';
async function localWithSuggested(): Promise<string> {
  for (const c of embedConnections().filter((x) => x.local)) if ((await findEmbedders(c.id)).models.some((x) => x.name === suggestedEmbedder)) return c.id;
  return '';
}
async function vectorsFix(): Promise<SetupFix> {
  const words = m().setup;
  const ready = await localWithSuggested();
  if (ready) return { kind: 'run', name: knowledgeVectors.name, input: { connection_id: ready, model: suggestedEmbedder }, label: words.vectorsOn(suggestedEmbedder) };
  const here = await ollamaModels(ollamaHere()).catch(() => null);
  if (!here) return { kind: 'command', command: installCommand('ollama'), label: words.vectorsInstall };
  if (!here.some((x) => x.name === suggestedEmbedder)) return { kind: 'command', command: `ollama pull ${suggestedEmbedder}`, label: words.vectorsPull(suggestedEmbedder) };
  const spec = providerSpec(OLLAMA_OPENAI);
  return { kind: 'run', name: connectionCreate.name, input: { name: spec?.name ?? OLLAMA_OPENAI, runtime: DUCKDOCK_RUNTIME, provider: OLLAMA_OPENAI, auth: 'endpoint', base_url: spec?.baseUrl ?? '', models: suggestedEmbedder }, label: words.vectorsConnect };
}

async function vectorsStep(): Promise<SetupStep> {
  const words = m().setup;
  const embedder = embedderNow();
  const base = { id: 'vectors' as const, required: false, title: words.vectors, benefit: words.vectorsBenefit };
  if (embedder) return { ...base, state: SETUP_STATE.done, value: words.onWith(embedder.model), hint: '', checkable: true, fix: null };
  return { ...base, state: SETUP_STATE.optional, value: words.off, hint: '', checkable: false, fix: await vectorsFix() };
}

export async function setupStatus(): Promise<SetupStatus> {
  const [git, ...programs] = await machineSteps();
  const steps = [...(git ? [git] : []), await agentStep(), projectStep(), termsStep(), await vectorsStep(), ...programs];
  return { ready: steps.every((s) => s.state !== SETUP_STATE.todo), later: setupLater(), steps };
}

const CHECKS: Partial<Record<SetupStep['id'], () => Promise<SetupChecked>>> = {
  agent: async () => {
    const connection = listConnections()[0];
    if (!connection) return { ok: false, detail: m().setup.agentSignIn };
    const { ok, detail, reason } = await checkConnection(connection.id);
    return { ok: !!ok, detail: ok ? m().setup.agentAnswers(connection.name, detail) : reason || detail };
  },
  vectors: async () => {
    const { connectionId, model } = embedderSettings();
    const checked = await checkEmbedder({ connectionId, model });
    return { ok: checked.ok, detail: checked.ok ? m().setup.vectorsAnswer(checked.dimensions) : checked.error };
  },
};

export const setupRead = define({
  name: 'setup.status',
  effect: 'read',
  description: 'What is set up on this DuckDock and what is still missing: git, a working agent connection, a project, search terms and embeddings for knowledge, and the programs optional features need on this machine: Java for model checking, a browser for agents, language servers for the code map. Each step carries its state (done, todo, optional), its value and what to do next.',
  input: z.object({}),
  run: () => setupStatus(),
});

export const setupCheck = define({
  name: 'setup.check',
  effect: 'write',
  description: 'Verify one setup step with a real request: `agent` sends one short request through the connection, `vectors` asks the embedding service for one vector. Answers whether it works and the concrete result.',
  input: z.object({ step: z.enum(SETUP_STEPS) }),
  run: async ({ step }, actor): Promise<SetupChecked> => {
    if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage);
    const check = CHECKS[step];
    if (!check) throw new CommandError('invalid', m().setup.notCheckable(step));
    return check();
  },
});
