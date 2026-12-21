import type { GpuFacts, MachineFacts } from '../platform/machine.js';
import { downloadBytes, type CatalogEntry } from './catalog.js';
import type { FitVerdict, LocalMachine } from './local.shared.js';

export const WINDOW_FLOOR_TOKENS = 65_536;
export const WINDOW_TARGET_TOKENS = 147_456;
export const LADDER_GROWTH = 1.5;
export const EARLY_SPILL_KV_SHARE = 0.15;
export const RUNTIME_OVERHEAD_BYTES = 1_610_612_736;
export const PREFILL_UBATCH = 2048;
export const LOGIT_BYTES = 4;
export const KV_Q8_FACTOR = 0.53125;
export const RECURRENT_STATE_PER_LAYER_BYTES = 4_194_304;
export const DISCRETE_MARGIN_MIN_BYTES = 2_147_483_648;
export const DISCRETE_MARGIN_SHARE = 0.09;
export const UNIFIED_HEADROOM_SHARE = 0.2;
export const WINDOWS_SHARED_GPU_SHARE = 0.5;
const WINDOW_COMPUTE_BYTES: Record<string, number> = { qwen4exp: 46 };

export interface Budget { usable: number; ram: number; total: number; unified: boolean; processorEngine: boolean; lazyReads: boolean }
export interface Fit { verdict: FitVerdict; window: number; spill: number; need: number }

const largest = (gpus: GpuFacts[]) => gpus.reduce<GpuFacts | null>((best, gpu) => (!best || (gpu.memory_bytes ?? 0) > (best.memory_bytes ?? 0) ? gpu : best), null);

function unified(pool: number, total: number, options: { processorEngine: boolean; lazyReads: boolean }): Budget {
  return { usable: Math.max(0, Math.floor(pool * (1 - UNIFIED_HEADROOM_SHARE))), ram: 0, total, unified: true, ...options };
}

function graphicsPool(facts: MachineFacts, graphics: GpuFacts[]): { pool: number; known: boolean } {
  const only = graphics.length === 1 ? graphics[0] : undefined;
  if (facts.system === 'darwin') return { pool: facts.ram_total_bytes, known: true };
  if (facts.system !== 'win32' || !only?.memory_bytes) return { pool: facts.ram_total_bytes, known: false };
  return { pool: Math.min(facts.ram_total_bytes, only.memory_bytes + Math.floor(facts.ram_total_bytes * WINDOWS_SHARED_GPU_SHARE)), known: true };
}

export function budgetOf(facts: MachineFacts): { budget: Budget; machine: LocalMachine } {
  const ram = facts.ram_total_bytes;
  const nvidia = largest(facts.gpus.filter((gpu) => gpu.vendor === 'nvidia' && gpu.memory_bytes));
  if (nvidia?.memory_bytes) {
    const total = nvidia.memory_bytes;
    const usable = Math.max(0, total - Math.max(DISCRETE_MARGIN_MIN_BYTES, Math.floor(total * DISCRETE_MARGIN_SHARE)));
    return { budget: { usable, ram, total, unified: false, processorEngine: false, lazyReads: true }, machine: { processor: facts.processor, gpu_name: nvidia.name, memory: 'gpu', gpu_bytes: total, ram_bytes: ram, usable_bytes: usable, gpu_known: true } };
  }
  const graphics = facts.gpus.filter((gpu) => gpu.vendor === 'amd' || gpu.vendor === 'intel' || gpu.vendor === 'apple');
  if (facts.system === 'darwin' || graphics.length) {
    const { pool, known } = graphicsPool(facts, graphics);
    const budget = unified(pool, pool, { processorEngine: false, lazyReads: !graphics.some((gpu) => gpu.vendor === 'amd' || gpu.vendor === 'intel') });
    return { budget, machine: { processor: facts.processor, gpu_name: graphics[0]?.name || facts.processor, memory: 'unified', gpu_bytes: pool, ram_bytes: ram, usable_bytes: budget.usable, gpu_known: known } };
  }
  const budget = unified(ram, ram, { processorEngine: true, lazyReads: true });
  return { budget, machine: { processor: facts.processor, gpu_name: '', memory: 'processor', gpu_bytes: 0, ram_bytes: ram, usable_bytes: budget.usable, gpu_known: true } };
}

export function ladder(native: number): number[] {
  const rungs: number[] = [];
  for (let step = WINDOW_FLOOR_TOKENS; step < native; step *= LADDER_GROWTH) rungs.push(Math.floor(step));
  rungs.push(native);
  return rungs;
}

export function contextBytes(entry: CatalogEntry, window: number): number {
  const factor = entry.kv_q8 ? KV_Q8_FACTOR : 1;
  const kv = entry.per_layer_f16 * factor * (entry.full_layers * window + entry.swa_layers * Math.min(window, entry.swa_window));
  const compute = (entry.window_compute_bytes || WINDOW_COMPUTE_BYTES[entry.architecture] || 0) * PREFILL_UBATCH * window;
  return Math.floor(kv) + entry.recurrent_layers * RECURRENT_STATE_PER_LAYER_BYTES + compute;
}

export const weightsBytes = (entry: CatalogEntry, budget: Budget): number => downloadBytes(entry) - (budget.lazyReads ? entry.lazy_bytes : 0);
export const overheadBytes = (entry: CatalogEntry): number => RUNTIME_OVERHEAD_BYTES + PREFILL_UBATCH * entry.vocab * LOGIT_BYTES;
export const needBytes = (entry: CatalogEntry, budget: Budget, window: number): number => weightsBytes(entry, budget) + contextBytes(entry, window) + overheadBytes(entry);

function spilledWindow(entry: CatalogEntry, budget: Budget, rungs: number[], floor: number): number {
  const cap = budget.usable * EARLY_SPILL_KV_SHARE;
  let window = floor;
  for (const rung of rungs) {
    if (rung < window) continue;
    if (contextBytes(entry, rung) > cap || needBytes(entry, budget, rung) > budget.usable + budget.ram) break;
    window = rung;
  }
  return window;
}

export function fitOf(entry: CatalogEntry, budget: Budget): Fit {
  const floor = Math.min(WINDOW_FLOOR_TOKENS, entry.native_window);
  const floorNeed = needBytes(entry, budget, floor);
  if (floorNeed > budget.usable + budget.ram) return { verdict: 'none', window: floor, spill: 0, need: floorNeed };
  const rungs = ladder(entry.native_window);
  const resident = rungs.filter((rung) => needBytes(entry, budget, rung) <= budget.usable).at(-1);
  const window = resident !== undefined && resident >= floor ? resident : spilledWindow(entry, budget, rungs, floor);
  const need = needBytes(entry, budget, window);
  const spill = Math.max(0, need - budget.usable);
  const verdict: FitVerdict = spill > 0 ? 'ram' : window >= Math.min(WINDOW_TARGET_TOKENS, entry.native_window) ? 'gpu_large' : 'gpu';
  return { verdict, window, spill, need };
}
