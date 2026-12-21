export const MEMORY_KINDS = ['gpu', 'unified', 'processor'] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

export interface LocalMachine {
  processor: string;
  gpu_name: string;
  memory: MemoryKind;
  gpu_bytes: number;
  ram_bytes: number;
  usable_bytes: number;
  gpu_known: boolean;
}

export const FIT_VERDICTS = ['gpu_large', 'gpu', 'ram', 'none'] as const;
export type FitVerdict = (typeof FIT_VERDICTS)[number];

export const PICK_REASONS = ['best-quality-resident', 'speed-gated-quality'] as const;
export type PickReason = (typeof PICK_REASONS)[number];

export const SPEEDS = ['fast', 'steady', 'slow'] as const;
export type Speed = (typeof SPEEDS)[number];

export interface LocalModelRow {
  id: string;
  name: string;
  description: string;
  license: string;
  license_url: string;
  license_open: boolean;
  quant: string;
  download_bytes: number;
  weights_bytes: number;
  speed: Speed;
  native_window: number;
  verdict: FitVerdict;
  start_window: number;
  need_bytes: number;
  recommended: PickReason | null;
}

export interface LocalCatalog { machine: LocalMachine; models: LocalModelRow[]; recommended: string | null }
