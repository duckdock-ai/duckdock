import { z } from 'zod';
import { cache } from '../platform/cache.js';
import { define } from '../platform/command.js';
import { machineFacts, type MachineFacts } from '../platform/machine.js';
import { downloadBytes, LOCAL_CATALOG } from './catalog.js';
import { budgetOf, fitOf, weightsBytes } from './fit.js';
import { SPEEDS, type LocalCatalog, type LocalMachine, type LocalModelRow } from './local.shared.js';
import { isDownloaded } from './models.js';
import { recommendedEntry, speedOf } from './recommend.js';

const MACHINE_TTL_MS = 30_000;
const MACHINE_KEY = 'this';
const facts = cache<MachineFacts>({ name: 'local.machine', ttlMs: MACHINE_TTL_MS, maxEntries: 1 });
const readFacts = () => facts.load(MACHINE_KEY, machineFacts);

const fitsRank = (row: LocalModelRow) => (row.verdict === 'none' ? 1 : 0);
export function byFitThenSpeedThenQuality(a: { quality: number; row: LocalModelRow }, b: { quality: number; row: LocalModelRow }): number {
  const bySpeed = fitsRank(a.row) === 0 ? SPEEDS.indexOf(a.row.speed) - SPEEDS.indexOf(b.row.speed) : 0;
  return fitsRank(a.row) - fitsRank(b.row) || bySpeed || b.quality - a.quality;
}

export function localCatalog(found: MachineFacts, downloaded: ReadonlySet<string> = new Set()): LocalCatalog {
  const { budget, machine } = budgetOf(found);
  const pick = recommendedEntry(LOCAL_CATALOG, budget);
  const rows = LOCAL_CATALOG.map((entry) => {
    const fit = fitOf(entry, budget);
    return { quality: entry.quality, row: { id: entry.id, name: entry.name, description: entry.description, license: entry.license, license_url: entry.license_url, license_open: entry.license_open, quant: entry.quant, download_bytes: downloadBytes(entry), weights_bytes: weightsBytes(entry, budget), speed: speedOf(entry, budget, fit), native_window: entry.native_window, verdict: fit.verdict, start_window: fit.window, need_bytes: fit.need, recommended: pick?.entry.id === entry.id ? pick.reason : null, downloaded: downloaded.has(entry.id) } };
  });
  return { machine, models: rows.sort(byFitThenSpeedThenQuality).map((one) => one.row), recommended: pick?.entry.id ?? null };
}

export const localMachine = define({
  name: 'local.machine',
  effect: 'read',
  description: 'What this computer offers for running a model on it: the processor, the GPU and its memory (or unified memory shared with the processor, or none: the processor runs the model), the RAM, and how much of it a model may use. gpu_known is false when the GPU memory could not be read and was counted from RAM.',
  input: z.object({}),
  run: async (): Promise<LocalMachine> => budgetOf(await readFacts()).machine,
});

export const localCatalogList = define({
  name: 'local.catalog',
  effect: 'read',
  description: 'The models DuckDock can run on this computer, each priced for it: the download size and the weights it holds in memory (smaller when the engine reads a large table from disk on demand), the expected speed (fast, steady or slow, from the memory bandwidth), whether it is downloaded already, whether it runs entirely on the GPU with a large context (gpu_large), entirely on the GPU (gpu), partly from RAM and slower (ram) or not at all (none), the context window it starts with, the memory it needs, and which one is recommended here and why. Answers with the machine as local.machine does.',
  input: z.object({}),
  run: async (): Promise<LocalCatalog> => {
    const present = await Promise.all(LOCAL_CATALOG.map(async (entry) => ((await isDownloaded(entry)) ? [entry.id] : [])));
    return localCatalog(await readFacts(), new Set(present.flat()));
  },
});
