import { downloadBytes, type CatalogEntry } from './catalog.js';
import { fitOf, type Budget, type Fit } from './fit.js';
import type { PickReason, Speed } from './local.shared.js';

export const PLEASANT_DECODE_TOK_S = 20;
export const FAST_DECODE_TOK_S = 40;
export const DISCRETE_BANDWIDTH_GB_S = 1000;
export const UNIFIED_BANDWIDTH_GB_S = 210;
export const PROCESSOR_BANDWIDTH_GB_S = 105;
export const SPILLED_BANDWIDTH_GB_S = 80;
const BYTES_PER_GB = 1e9;

export function decodeTokS(entry: CatalogEntry, budget: Budget, spilled: boolean): number {
  const bandwidth = spilled ? SPILLED_BANDWIDTH_GB_S : budget.processorEngine ? PROCESSOR_BANDWIDTH_GB_S : budget.unified ? UNIFIED_BANDWIDTH_GB_S : DISCRETE_BANDWIDTH_GB_S;
  return (bandwidth * BYTES_PER_GB) / Math.max(1, downloadBytes(entry) * entry.decode_fraction);
}

const resident = (fit: Fit) => fit.verdict === 'gpu' || fit.verdict === 'gpu_large';

export function recommendedEntry(entries: readonly CatalogEntry[], budget: Budget): { entry: CatalogEntry; reason: PickReason } | null {
  const fitting = entries.filter((entry) => entry.recommend && resident(fitOf(entry, budget)));
  const pleasant = fitting.filter((entry) => decodeTokS(entry, budget, false) >= PLEASANT_DECODE_TOK_S);
  const pick = pleasant.reduce<CatalogEntry | null>((best, entry) => (!best || entry.quality > best.quality || (entry.quality === best.quality && downloadBytes(entry) < downloadBytes(best)) ? entry : best), null);
  if (!pick) return null;
  return { entry: pick, reason: fitting.some((entry) => entry.quality > pick.quality) ? 'speed-gated-quality' : 'best-quality-resident' };
}

export function speedOf(entry: CatalogEntry, budget: Budget, fit: Fit): Speed {
  const rate = decodeTokS(entry, budget, fit.spill > 0);
  return rate >= FAST_DECODE_TOK_S ? 'fast' : rate >= PLEASANT_DECODE_TOK_S ? 'steady' : 'slow';
}
