import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { settingsSet } from '../admin/systemCommands.js';
import { connectionCheck, connectionCreate, connectionUpdate } from '../agents/connectionCommands.js';
import { CUSTOM_PROVIDER, DUCKDOCK_RUNTIME } from '../agents/providers.shared.js';
import { getConnection } from '../db.js';
import { CommandError, define, mayManage, run, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { machineFacts, nvidiaDriver } from '../platform/machine.js';
import { whenServerStops } from '../platform/serverStop.js';
import { LOCAL_ENGINE, MODEL_ROLES, settingValue } from '../settings/config.js';
import { registerWindowGrower } from '../agents/modelLimits.js';
import { LOCAL_CATALOG } from './catalog.js';
import { growLocal } from './growth.js';
import { download } from './download.js';
import { chooseBackends, ENGINE_LOCK, installedEngine, installEngine, type Engine } from './engine.js';
import { listJobs, registerRunner, startJob, type JobControl } from './jobs.js';
import { localCatalog } from './localCommands.js';
import type { LocalServer } from './local.shared.js';
import { modelSources } from './models.js';
import { ladder } from './fit.js';
import { partialsDir, runtimesDir } from './localHome.js';
import { planModels, readDecisions, setWindowOverride, windowOverrides, writePresets } from './presets.js';
import { routerJson, serverKey, serverLoads, serverView, startEngineServer, stopEngineServer, touch, unloadModel } from './server.js';

const CONNECTION_NAME = 'This computer';
const connectionFile = () => join(runtimesDir(), 'connection.json');
const operator: Actor = { kind: 'operator' };
const noConnection = (): string => '';
const noEngine = (): null => null;
const startLater = (): void => undefined;

const manage = (actor: Actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage); };

async function engineHere(): Promise<Engine> {
  const facts = await machineFacts();
  const vendor = facts.gpus.find((gpu) => gpu.vendor === 'nvidia')?.vendor ?? facts.gpus[0]?.vendor ?? 'none';
  for (const backend of [...chooseBackends(vendor, null).order, 'cpu' as const]) {
    const engine = await installedEngine(backend);
    if (engine) return engine;
  }
  throw new CommandError('conflict', m().localNoEngine);
}

async function savedConnection(): Promise<string> { return (await readFile(connectionFile(), 'utf8').catch(noConnection)).trim(); }

async function connect(baseUrl: string, models: string[], actor: Actor): Promise<string> {
  const form = { auth: 'endpoint' as const, base_url: baseUrl, models: models.join(', '), secret: await serverKey(), provider: CUSTOM_PROVIDER, runs_here: true };
  const kept = await savedConnection();
  if (kept && getConnection(kept)) { await run(connectionUpdate, { id: kept, ...form }, actor); return kept; }
  const made = await run(connectionCreate, { name: CONNECTION_NAME, runtime: DUCKDOCK_RUNTIME, ...form }, actor);
  await writeFile(`${connectionFile()}.next`, made.id);
  await rename(`${connectionFile()}.next`, connectionFile());
  return made.id;
}

export async function refreshLocal(actor: Actor = operator): Promise<{ status: string; connection_id: string | null; models: string[] }> {
  const engine = await engineHere();
  const facts = await machineFacts();
  const planned = await planModels(facts);
  const served = planned.filter((one) => !one.refused).map((one) => one.id);
  if (!served.length) throw new CommandError('conflict', m().localNoModels);
  await writePresets(planned);
  await stopEngineServer();
  const view = await startEngineServer(engine);
  if (view.status !== 'running' || !view.base_url) throw new CommandError('conflict', m().localDidNotStart(view.error));
  const id = await connect(view.base_url, served, actor);
  void run(connectionCheck, { id }, actor);
  return { status: view.status, connection_id: id, models: served };
}

export const localStart = define({
  name: 'local.start',
  effect: 'write',
  lead: 'ask',
  description: 'Start the engine that runs downloaded models on this computer, or restart it so it serves every model downloaded since, and keep it on across restarts of DuckDock. It is reached as the connection "This computer", which is made or updated and then checked with a real reply. Needs an installed engine (local.engine_install) and a downloaded model (local.download).',
  input: z.object({}),
  run: async (_input, actor) => {
    manage(actor);
    const started = await refreshLocal(actor);
    await run(settingsSet, { [LOCAL_ENGINE]: 'on' }, actor);
    return started;
  },
});

export const localStop = define({
  name: 'local.stop',
  effect: 'write',
  lead: 'ask',
  description: 'Turn the local engine off: it stops, every model leaves memory, and it stays off when DuckDock starts again until local.start. The connection "This computer" stays but has nothing to answer it.',
  input: z.object({}),
  run: async (_input, actor) => {
    manage(actor);
    await stopEngineServer();
    await run(settingsSet, { [LOCAL_ENGINE]: 'off' }, actor);
    return { ok: true };
  },
});

const routerModels = z.object({ data: z.array(z.object({ id: z.string(), status: z.object({ value: z.string() }).partial().optional() })) });

export const localServer = define({
  name: 'local.server',
  effect: 'read',
  description: 'The local engine now: off, starting, running or failed (with the reason), its address, the pinned engine release and build it runs, each downloaded model with the context window it starts with, whether part of it runs from RAM, whether it is loaded in memory right now, and for a model loading into memory the stage and percent.',
  input: z.object({}),
  run: async (): Promise<LocalServer> => {
    const view = serverView();
    const listed = routerModels.safeParse(await routerJson('/models'));
    const loaded = new Map(listed.success ? listed.data.data.map((one) => [one.id, one.status?.value ?? 'unknown']) : []);
    const chosen = await windowOverrides();
    const models = (await readDecisions()).map((one) => ({ ...one, state: loaded.get(one.id) ?? 'unloaded', steps: ladder(one.native), chosen: chosen[one.id] ?? null }));
    const connection_id = (await savedConnection()) || null;
    const chat_model = connection_id && settingValue(MODEL_ROLES.lead.connection) === connection_id ? settingValue(MODEL_ROLES.lead.model) || null : null;
    return { ...view, release: ENGINE_LOCK.tag, connection_id, chat_model, models, loading: serverLoads() };
  },
});

export const localUnload = define({
  name: 'local.unload',
  effect: 'write',
  description: 'Free the memory a loaded local model holds now; the next request to it loads it again. model_id as local.server lists it.',
  input: z.object({ model_id: z.string().trim().min(1) }),
  run: async ({ model_id }, actor) => { manage(actor); return { ok: await unloadModel(model_id) }; },
});

export const localUse = define({
  name: 'local.use',
  effect: 'write',
  lead: 'ask',
  description: 'Make a downloaded local model the one the lead agent works with, through the connection "This computer". model_id as local.server lists it; the engine must be running.',
  input: z.object({ model_id: z.string().trim().min(1) }),
  run: async ({ model_id }, actor) => {
    manage(actor);
    const id = await savedConnection();
    if (!id || serverView().status !== 'running') throw new CommandError('conflict', m().localNotRunning);
    await run(settingsSet, { chat_model: model_id, chat_connection: id }, actor);
    return { ok: true };
  },
});

export const localWindowSet = define({
  name: 'local.window_set',
  effect: 'write',
  description: 'Choose the context window a local model starts with, as a step of its ladder (64K, 96K, 144K and so on up to the model\'s own window); null returns to the window DuckDock picks. The window only grows past the chosen one when it still fits in memory; the engine restarts to apply it.',
  input: z.object({ model_id: z.string().trim().min(1), window: z.number().int().positive().nullable() }),
  run: async ({ model_id, window }, actor) => {
    manage(actor);
    const native = LOCAL_CATALOG.find((entry) => entry.id === model_id)?.native_window ?? (await readDecisions()).find((one) => one.id === model_id)?.native;
    if (!native) throw new CommandError('not_found', m().localUnknownModel(model_id));
    if (window !== null && !ladder(native).includes(window)) throw new CommandError('invalid', m().localWindowNotOnLadder(ladder(native).join(', ')));
    await setWindowOverride(model_id, window);
    return serverView().status === 'running' ? refreshLocal(actor) : { ok: true };
  },
});

export const localCheck = define({
  name: 'local.check',
  effect: 'read',
  description: 'Check the local engine step by step and say which step fails: an engine build is installed and starts, a model is downloaded, the engine answers, and the default model replies to a short question.',
  input: z.object({}),
  run: async () => {
    const engine = await engineHere().catch(noEngine);
    const decisions = await readDecisions();
    const view = serverView();
    const first = decisions.find((one) => !one.refused);
    const reply = view.status === 'running' && view.port && first ? await touch(view.port, first.id) : null;
    return { engine: engine ? `${engine.tag} ${engine.backend}` : null, models: decisions.filter((one) => !one.refused).length, server: view.status, server_error: view.error, reply: reply?.text ?? null, replied: reply?.ok ?? false };
  },
});

registerWindowGrower(growLocal(() => refreshLocal()));

async function runSetup(target: string, control: JobControl): Promise<void> {
  const entry = LOCAL_CATALOG.find((one) => one.id === target);
  if (!entry) throw new CommandError('not_found', m().localUnknownModel(target));
  const facts = await machineFacts();
  const vendor = facts.gpus.find((gpu) => gpu.vendor === 'nvidia')?.vendor ?? facts.gpus[0]?.vendor ?? 'none';
  const choice = chooseBackends(vendor, vendor === 'nvidia' ? await nvidiaDriver() : null);
  const backend = choice.order[0];
  if (!backend) throw new CommandError('conflict', m().localNoEngineChoice);
  if (!(await installedEngine(backend))) {
    control.phase('engine');
    await installEngine(backend, { signal: control.signal, onProgress: control.progress, onUnpack: () => control.phase('unpacking'), onCheck: () => control.phase('checking') });
  }
  control.phase('downloading');
  await download(modelSources(entry), { partials: partialsDir(), signal: control.signal, onProgress: control.progress, onVerify: () => control.phase('verifying') });
  control.phase('starting');
  await refreshLocal();
  await run(settingsSet, { [LOCAL_ENGINE]: 'on' }, operator);
  const id = await savedConnection();
  if (id) await run(settingsSet, { chat_model: entry.id, chat_connection: id }, operator);
}
registerRunner('setup', runSetup);

export const localSetup = define({
  name: 'local.setup',
  effect: 'write',
  lead: 'ask',
  description: 'Set up a model on this computer in one go, as a background job: install the engine that fits it if it is missing, download the model, start the engine and make the model the one the lead agent works with. model_id from local.catalog; when left out, the model recommended for this computer. Only one setup runs at a time. Answers with the job; follow it with local.jobs.',
  input: z.object({ model_id: z.string().trim().min(1).optional() }),
  run: async ({ model_id }, actor) => {
    manage(actor);
    const running = (await listJobs()).find((job) => job.kind === 'setup' && job.status === 'running');
    if (running) return running;
    const target = model_id ?? localCatalog(await machineFacts()).recommended;
    if (!target) throw new CommandError('conflict', m().localNoRecommendation);
    return startJob('setup', target);
  },
});

export function startLocalAtBoot(): void {
  whenServerStops(stopEngineServer);
  if (settingValue(LOCAL_ENGINE) !== 'on') return;
  void refreshLocal().catch(startLater);
}
