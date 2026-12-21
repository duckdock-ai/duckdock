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
  downloaded: boolean;
}

export interface LocalCatalog { machine: LocalMachine; models: LocalModelRow[]; recommended: string | null }

export const BACKENDS = ['metal', 'cuda', 'cuda12', 'vulkan', 'hip', 'cpu'] as const;
export type Backend = (typeof BACKENDS)[number];

export const JOB_KINDS = ['engine', 'model', 'setup'] as const;
export type JobKind = (typeof JOB_KINDS)[number];
export const JOB_STATUSES = ['running', 'paused', 'done', 'failed'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export const JOB_PHASES = ['waiting', 'engine', 'downloading', 'verifying', 'unpacking', 'checking', 'starting', 'done'] as const;
export type JobPhase = (typeof JOB_PHASES)[number];

export interface LocalJob {
  id: string;
  kind: JobKind;
  target: string;
  status: JobStatus;
  phase: JobPhase;
  done_bytes: number;
  total_bytes: number;
  bytes_per_second: number | null;
  seconds_left: number | null;
  error: string;
  started_at: number;
  updated_at: number;
}

export const SERVER_STATUSES = ['off', 'starting', 'running', 'failed'] as const;
export type ServerStatus = (typeof SERVER_STATUSES)[number];
export interface ServerView { status: ServerStatus; port: number | null; base_url: string | null; error: string; engine: string | null; restarts: number }
export interface LocalLoading { stage: string; percent: number | null; at: number }
export interface LocalServerModel { id: string; window: number; native: number; spilled: boolean; refused: boolean; state: string; steps: number[]; chosen: number | null }
export interface LocalServer extends ServerView { release: string; connection_id: string | null; chat_model: string | null; models: LocalServerModel[]; loading: Record<string, LocalLoading> }
