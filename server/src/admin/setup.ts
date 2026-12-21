import { z } from 'zod';
import { checkConnection } from '../agents/connections.js';
import { getProject, listConnections, listProjects, type Connection } from '../db.js';
import { checkEmbedder, embedConnections, embedderNow, findEmbedders, ollamaHere, ollamaModels, suggestedEmbedder } from '../knowledge/embeddings.js';
import { knowledgeVectors } from '../knowledge/indexCommands.js';
import { DEFAULT_DOCUMENT_GLOBS, documentGlobs, previewDocuments } from '../knowledge/documents.js';
import { placeService } from '../agents/ask.js';
import { connectionCreate } from '../agents/connectionCommands.js';
import { DUCKDOCK_RUNTIME, providerSpec } from '../agents/providers.shared.js';
import { accounts } from '../people/auth.js';
import { cache } from '../platform/cache.js';
import { CommandError, define, mayManage } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { embedderSettings, serviceRun, setupLater, termsModel } from '../settings/config.js';
import { serviceKeys } from '../settings/serviceRoles.shared.js';
import { installCommand, machineSteps } from './programs.js';
import { SETUP_STATE, SETUP_STEPS, type SetupChecked, type SetupFix, type SetupStatus, type SetupStep } from './setup.shared.js';

const NAMES_SHOWN = 3;

const connectionShown = (c: Connection): string => {
  const provider = providerSpec(c.provider)?.name;
  return provider && provider !== c.name ? `${c.name} · ${provider}` : c.name;
};
const shownNames = (names: string[]): string => {
  const shown = names.slice(0, NAMES_SHOWN).join(', ');
  return names.length > NAMES_SHOWN ? m().setup.andMore(shown, names.length - NAMES_SHOWN) : shown;
};

interface MachineFacts { programs: SetupStep[]; claude: { installed: boolean; signedIn: boolean } | null }
const MACHINE_KEY = 'here';
const MACHINE_FACTS_KEPT = 1;
async function readMachine(): Promise<MachineFacts> {
  const [programs, signedIn] = await Promise.all([machineSteps(), accounts()]);
  const claude = signedIn.find((a) => a.provider === 'claude');
  return { programs, claude: claude ? { installed: claude.installed, signedIn: claude.signedIn } : null };
}
const machine = cache<MachineFacts>({ name: 'setup.machine', maxEntries: MACHINE_FACTS_KEPT, dropOn: () => ({ auth: () => { rereadMachine(); } }) });
const machineFacts = (recheck: boolean) => machine.load(MACHINE_KEY, readMachine, { anew: recheck });
function rereadMachine() { machineFacts(true).catch((e: unknown) => console.error('duckdock setup machine check failed:', e instanceof Error ? e.message : String(e))); }
export const checkMachineAtStart = rereadMachine;

function agentStep(facts: MachineFacts): SetupStep {
  const words = m().setup;
  const working = listConnections().filter((c) => c.ok).map(connectionShown);
  if (working.length) return { id: 'agent', required: true, state: SETUP_STATE.done, title: words.agent, value: shownNames(working), hint: '', checkable: true };
  const { claude } = facts;
  const hint = !claude?.installed ? words.agentInstall : claude.signedIn ? words.agentCheck : words.agentSignIn;
  return { id: 'agent', required: true, state: SETUP_STATE.todo, title: words.agent, value: words.notSet, hint, checkable: listConnections().length > 0 };
}

function projectStep(): SetupStep {
  const words = m().setup;
  const names = listProjects().map((p) => p.name);
  if (!names.length) return { id: 'project', required: true, state: SETUP_STATE.todo, title: words.project, value: words.notSet, hint: words.projectHint, checkable: false };
  return { id: 'project', required: true, state: SETUP_STATE.done, title: words.project, value: shownNames(names), hint: '', checkable: false };
}

const TERMS_DEFAULT = 'haiku';
const termsPlace = (model: string) => placeService({ connectionId: serviceRun('terms').connectionId, model }).catch(() => null);
async function termsStep(): Promise<SetupStep> {
  const words = m().setup;
  const model = termsModel();
  const place = await termsPlace(model || TERMS_DEFAULT);
  const runs = place?.model || model || TERMS_DEFAULT;
  const fix = model ? null : { kind: 'setting' as const, key: serviceKeys('terms').model, value: TERMS_DEFAULT, label: words.termsOn(runs) };
  return { id: 'terms', required: false, state: model ? SETUP_STATE.done : SETUP_STATE.optional, title: words.terms, value: model ? words.onWith(runs) : words.off, hint: '', checkable: false, benefit: words.termsBenefit, fix };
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

export async function setupStatus(recheck = false): Promise<SetupStatus> {
  const facts = await machineFacts(recheck);
  const [git, ...programs] = facts.programs;
  const steps = [...(git ? [git] : []), agentStep(facts), projectStep(), await termsStep(), await vectorsStep(), ...programs];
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
  description: 'What is set up on this DuckDock and what is still missing: git, a working agent connection, a project, search terms and embeddings for knowledge, and the programs optional features need on this machine: Java for model checking, a browser for agents, language servers for the code map. Each step carries its state (done, todo, optional), its value and what to do next. The programs and sign-ins of this machine are the ones found at the start or at the last recheck; recheck: true looks at the machine again.',
  input: z.object({ recheck: z.boolean().default(false) }),
  run: ({ recheck }) => setupStatus(recheck),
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

export const setupKnowledge = define({
  name: 'setup.knowledge',
  effect: 'read',
  description: 'What the knowledge step of the first run offers for a project, without changing anything: the documents of its repository DuckDock would search (README and docs/ in every format it reads, PDF and Word included) with how many chunks each gives and which are left out and why, the rule files agents already get, the model that would write the search terms and how many requests that takes once, and whether search by meaning can be turned on with a model on this machine.',
  input: z.object({ project_id: z.string() }),
  run: async ({ project_id }) => {
    const project = getProject(project_id);
    if (!project) throw new CommandError('not_found', m().projectMissing);
    const globs = documentGlobs(project);
    const preview = await previewDocuments(project, globs.length ? globs : DEFAULT_DOCUMENT_GLOBS);
    const terms = { model: termsModel(), connectionId: serviceRun('terms').connectionId };
    const place = terms.model ? await termsPlace(terms.model) : null;
    const embedder = embedderNow();
    return {
      documents: { on: globs.length > 0, globs: globs.length ? globs : DEFAULT_DOCUMENT_GLOBS, files: preview.documents, rules: preview.rules },
      terms: { on: !!terms.model, model: place?.model || terms.model, connection: place?.connection.name ?? '', requests: preview.documents.reduce((sum, d) => sum + d.chunks, 0) },
      vectors: { on: !!embedder, model: embedder?.model ?? '', fix: embedder ? null : await vectorsFix() },
    };
  },
});
