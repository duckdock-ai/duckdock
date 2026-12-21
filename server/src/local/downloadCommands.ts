import { z } from 'zod';
import { CommandError, define, mayManage, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { machineFacts, nvidiaDriver } from '../platform/machine.js';
import { LOCAL_CATALOG, type CatalogEntry } from './catalog.js';
import { download, dropPartials, type Source } from './download.js';
import { chooseBackends, currentTarget, ENGINE_LOCK, engineSources, installedEngine, installEngine, type Skipped } from './engine.js';
import { activeJob, listJobs, pauseJob, registerRunner, removeJob, resumeJob, startJob, type JobControl } from './jobs.js';
import { BACKENDS, type Backend, type LocalJob } from './local.shared.js';
import { partialsDir } from './localHome.js';
import { deleteModel, modelSources } from './models.js';
import { serverView } from './server.js';
import { refreshLocal } from './serverCommands.js';

const manage = (actor: Actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage); };
function entryOf(id: string): CatalogEntry {
  const entry = LOCAL_CATALOG.find((one) => one.id === id);
  if (!entry) throw new CommandError('not_found', m().localUnknownModel(id));
  return entry;
}
const nothingLeftToServe = (): null => null;
const isBackend = (name: string): name is Backend => (BACKENDS as readonly string[]).includes(name);

async function engineChoice(): Promise<{ order: Backend[]; skipped: Skipped[] }> {
  const facts = await machineFacts();
  const vendor = facts.gpus.find((gpu) => gpu.vendor === 'nvidia')?.vendor ?? facts.gpus[0]?.vendor ?? 'none';
  return chooseBackends(vendor, vendor === 'nvidia' ? await nvidiaDriver() : null);
}

async function runEngine(target: string, control: JobControl): Promise<void> {
  if (!isBackend(target)) throw new CommandError('invalid', m().localNoBuild(target, currentTarget()));
  await installEngine(target, { signal: control.signal, onProgress: control.progress, onVerify: () => control.phase('verifying'), onUnpack: () => control.phase('unpacking'), onCheck: () => control.phase('checking') });
}

async function runModel(target: string, control: JobControl): Promise<void> {
  await download(modelSources(entryOf(target)), { partials: partialsDir(), signal: control.signal, onProgress: control.progress, onVerify: () => control.phase('verifying') });
  if (serverView().status === 'running') await refreshLocal();
}

registerRunner('engine', runEngine);
registerRunner('model', runModel);

export const localEngine = define({
  name: 'local.engine',
  effect: 'read',
  description: 'The engine that runs models on this computer: the engine builds that fit it in the order DuckDock tries them (metal, cuda, cuda12, vulkan, hip or cpu), the builds it skipped and why (an NVIDIA driver too old for the build, with its CUDA version and the one needed, or a GPU the build has no code for), the pinned engine release, and which build is installed.',
  input: z.object({}),
  run: async () => {
    const choice = await engineChoice();
    const installed = await Promise.all(choice.order.map(async (backend) => ((await installedEngine(backend)) ? [backend] : [])));
    return { tag: ENGINE_LOCK.tag, target: currentTarget(), ...choice, installed: installed.flat() };
  },
});

export const localEngineInstall = define({
  name: 'local.engine_install',
  effect: 'write',
  lead: 'ask',
  description: 'Download, check and install the engine that runs models on this computer, as a background job: backend picks a build (metal, cuda, cuda12, vulkan, hip or cpu), and when left out DuckDock takes the first build that fits, as local.engine lists. Every archive is checked against its pinned sha256 before it is unpacked, and the engine must start before it is installed. Answers with the job; follow it with local.jobs.',
  input: z.object({ backend: z.enum(BACKENDS).optional() }),
  run: async ({ backend }, actor): Promise<LocalJob> => {
    manage(actor);
    const chosen = backend ?? (await engineChoice()).order[0];
    if (!chosen) throw new CommandError('conflict', m().localNoEngineChoice);
    if (!ENGINE_LOCK.backends[chosen]?.[currentTarget()]) throw new CommandError('invalid', m().localNoBuild(chosen, currentTarget()));
    return startJob('engine', chosen);
  },
});

export const localDownload = define({
  name: 'local.download',
  effect: 'write',
  lead: 'ask',
  description: 'Download a model from local.catalog to this computer, as a background job: model_id is its id there. The download resumes where it stopped, checks every file against its pinned sha256 and refuses to start when the disk lacks the space. Answers with the job; follow it with local.jobs, pause it with local.job_pause.',
  input: z.object({ model_id: z.string().trim().min(1) }),
  run: async ({ model_id }, actor): Promise<LocalJob> => {
    manage(actor);
    return startJob('model', entryOf(model_id).id);
  },
});

export const localJobs = define({
  name: 'local.jobs',
  effect: 'read',
  description: 'The engine installs and model downloads, newest first: kind (engine or model), target (the build or the model id), status (running, paused, done or failed), phase (downloading, verifying, unpacking, checking, done), bytes done of the total, speed and seconds left while it moves, and the error of a failed one.',
  input: z.object({}),
  run: () => listJobs(),
});

const jobInput = z.object({ id: z.string().trim().min(1) });
const found = <T>(job: T | null): T => { if (!job) throw new CommandError('not_found', m().localJobNotFound); return job; };

export const localJobPause = define({
  name: 'local.job_pause',
  effect: 'write',
  description: 'Pause a running download or engine install by its job id. The part already downloaded is kept; local.job_resume continues from there.',
  input: jobInput,
  run: async ({ id }, actor) => { manage(actor); return found(await pauseJob(id)); },
});

export const localJobResume = define({
  name: 'local.job_resume',
  effect: 'write',
  description: 'Resume a paused or failed download or engine install by its job id, from the bytes already downloaded.',
  input: jobInput,
  run: async ({ id }, actor) => {
    manage(actor);
    const job = found(await resumeJob(id));
    if (job === 'not_paused') throw new CommandError('conflict', m().localJobNotPaused);
    return job;
  },
});

export const partialSourcesOf = (job: Pick<LocalJob, 'kind' | 'target'>): Source[] => {
  if (job.kind === 'engine') return isBackend(job.target) ? engineSources(job.target) : [];
  const entry = LOCAL_CATALOG.find((one) => one.id === job.target);
  return entry ? modelSources(entry) : [];
};

export const localJobCancel = define({
  name: 'local.job_cancel',
  effect: 'destructive',
  description: 'Cancel a download or engine install by its job id and delete the part already downloaded. Files that finished before stay.',
  input: jobInput,
  run: async ({ id }, actor) => {
    manage(actor);
    await dropPartials(partialSourcesOf(found(await removeJob(id))), partialsDir());
    return { ok: true };
  },
});

export const localModelDelete = define({
  name: 'local.model_delete',
  effect: 'destructive',
  lead: 'ask',
  description: 'Delete a downloaded model\'s files from this computer by its model_id from local.catalog. Refused while it downloads.',
  input: z.object({ model_id: z.string().trim().min(1) }),
  run: async ({ model_id }, actor) => {
    manage(actor);
    const entry = entryOf(model_id);
    if (await activeJob('model', entry.id)) throw new CommandError('conflict', m().localModelBusy);
    await deleteModel(entry);
    if (serverView().status === 'running') await refreshLocal(actor).catch(nothingLeftToServe);
    return { ok: true };
  },
});
