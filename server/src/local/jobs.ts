import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';
import { announce } from '../platform/bus.js';
import { CommandError } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { UnpackFailed } from './archive.js';
import { DownloadFailed, DownloadPaused } from './download.js';
import { EngineFailed } from './engine.js';
import { JOB_KINDS, JOB_PHASES, JOB_STATUSES, type JobKind, type JobPhase, type LocalJob } from './local.shared.js';
import { jobsFile } from './localHome.js';

export const PROGRESS_EVENT_MS = 1_000;
export const RATE_WINDOW_MS = 10_000;
export const RATE_MIN_ELAPSED_MS = 2_000;
export const KEPT_FINISHED = 20;
const BYTES_PER_GB = 1_073_741_824;
const SECOND_MS = 1_000;

const jobShape = z.object({
  id: z.string(), kind: z.enum(JOB_KINDS), target: z.string(), status: z.enum(JOB_STATUSES), phase: z.enum(JOB_PHASES),
  done_bytes: z.number(), total_bytes: z.number(), bytes_per_second: z.number().nullable(), seconds_left: z.number().nullable(), error: z.string(), started_at: z.number(), updated_at: z.number(),
});

export interface JobControl { signal: AbortSignal; progress: (done: number, total: number) => void; phase: (phase: JobPhase) => void }
export type Runner = (target: string, control: JobControl) => Promise<void>;

const runners = new Map<JobKind, Runner>();
const jobs = new Map<string, LocalJob>();
const running = new Map<string, { abort: AbortController; samples: [number, number][]; announced: number; ended: Promise<void> }>();
let loaded: Promise<void> | null = null;

const noJobsYet = (): string => '';
export const registerRunner = (kind: JobKind, runner: Runner): void => { runners.set(kind, runner); };

async function load(): Promise<void> {
  const text = await readFile(jobsFile(), 'utf8').catch(noJobsYet);
  for (const job of readJson(text, z.array(jobShape), [])) jobs.set(job.id, job.status === 'running' ? { ...job, status: 'paused', bytes_per_second: null, seconds_left: null } : job);
}
const ready = () => (loaded ??= load());

async function write(): Promise<void> {
  const finished = [...jobs.values()].filter((job) => job.status === 'done' || job.status === 'failed').sort((a, b) => b.updated_at - a.updated_at);
  for (const old of finished.slice(KEPT_FINISHED)) jobs.delete(old.id);
  const path = jobsFile();
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.next`, JSON.stringify([...jobs.values()]));
  await rename(`${path}.next`, path);
}

let saving: Promise<void> = Promise.resolve();
const save = (): Promise<void> => (saving = saving.then(write, write));

const gb = (bytes: number) => `${(bytes / BYTES_PER_GB).toFixed(1)} GB`;

export function explain(error: unknown): string {
  if (error instanceof DownloadFailed) {
    const d = error.detail;
    const text = { space: () => m().localNoSpace(gb(Number(d.needed)), gb(Number(d.free))), hash: () => m().localDamaged, network: () => m().localNetwork(String(d.host), Number(d.tries)), refused: () => m().localRefused(String(d.host)), insecure: () => m().localInsecure, protocol: () => m().localProtocol(error.message) };
    return text[error.reason]();
  }
  if (error instanceof EngineFailed) return error.reason === 'did_not_start' ? m().localDidNotStart(error.detail || error.message) : error.reason === 'no_server' ? m().localNoServer : error.message;
  if (error instanceof UnpackFailed) return m().localUnpack(error.message);
  return error instanceof Error ? error.message : String(error);
}

function publish(job: LocalJob, always: boolean): void {
  const live = running.get(job.id);
  const now = Date.now();
  if (!always && live && now - live.announced < PROGRESS_EVENT_MS) return;
  if (live) live.announced = now;
  announce({ type: 'local_job', job });
}

export function rateOf(samples: [number, number][], done: number, total: number): { rate: number | null; left: number | null } {
  const first = samples[0];
  const last = samples.at(-1);
  if (!first || !last || last[0] - first[0] < RATE_MIN_ELAPSED_MS || done <= first[1]) return { rate: null, left: null };
  const rate = ((done - first[1]) / (last[0] - first[0])) * SECOND_MS;
  return { rate, left: total ? Math.max(0, Math.round((total - done) / rate)) : null };
}

function update(id: string, change: Partial<LocalJob>, always = true): void {
  const job = jobs.get(id);
  if (!job) return;
  const next = { ...job, ...change, updated_at: Date.now() };
  jobs.set(id, next);
  publish(next, always);
}

function controlFor(id: string, abort: AbortController): JobControl {
  return {
    signal: abort.signal,
    phase: (phase) => update(id, { phase }),
    progress: (done, total) => {
      const live = running.get(id);
      if (!live) return;
      const now = Date.now();
      live.samples.push([now, done]);
      while (live.samples.length > 1 && now - (live.samples[0]?.[0] ?? now) > RATE_WINDOW_MS) live.samples.shift();
      const { rate, left } = rateOf(live.samples, done, total);
      update(id, { done_bytes: done, total_bytes: total, bytes_per_second: rate, seconds_left: left }, false);
    },
  };
}

function launch(job: LocalJob): void {
  const runner = runners.get(job.kind);
  if (!runner) return;
  const abort = new AbortController();
  const samples: [number, number][] = [];
  const live = { abort, samples, announced: 0, ended: Promise.resolve() };
  running.set(job.id, live);
  update(job.id, { status: 'running', error: '', phase: 'downloading' });
  live.ended = runner(job.target, controlFor(job.id, abort)).then(
    () => finishJob(job.id, { status: 'done', phase: 'done', bytes_per_second: null, seconds_left: null }),
    (error: unknown) => finishJob(job.id, error instanceof DownloadPaused || abort.signal.aborted ? { status: 'paused', bytes_per_second: null, seconds_left: null } : { status: 'failed', error: explain(error), bytes_per_second: null, seconds_left: null }),
  );
}

async function finishJob(id: string, change: Partial<LocalJob>): Promise<void> {
  running.delete(id);
  if (!jobs.has(id)) return;
  update(id, change);
  await save();
}

export async function listJobs(): Promise<LocalJob[]> {
  await ready();
  return [...jobs.values()].sort((a, b) => b.started_at - a.started_at);
}

const ENGINE_LANE = 'engine';
type Wanted = Pick<LocalJob, 'kind' | 'target'>;
const holdsOf = (job: Wanted): string[] => (job.kind === 'engine' ? [ENGINE_LANE] : job.kind === 'model' ? [`model:${job.target}`] : [`model:${job.target}`, ENGINE_LANE]);
const isLive = (job: LocalJob) => job.status === 'running' || running.has(job.id);

function holderOf(wanted: Wanted, except = ''): LocalJob | undefined {
  const held = holdsOf(wanted);
  return [...jobs.values()].find((job) => job.id !== except && isLive(job) && holdsOf(job).some((hold) => held.includes(hold)));
}

function refuseWhileHeld(wanted: Wanted, except = ''): void {
  const holder = holderOf(wanted, except);
  if (holder) throw new CommandError('conflict', m().localJobBusy(holder.kind, holder.target));
}

export async function startJob(kind: JobKind, target: string): Promise<LocalJob> {
  await ready();
  const open = [...jobs.values()].find((job) => job.kind === kind && job.target === target && (job.status === 'running' || job.status === 'paused'));
  if (open && isLive(open)) return open;
  refuseWhileHeld({ kind, target }, open?.id);
  const now = Date.now();
  const job: LocalJob = open ?? { id: randomUUID(), kind, target, status: 'running', phase: 'waiting', done_bytes: 0, total_bytes: 0, bytes_per_second: null, seconds_left: null, error: '', started_at: now, updated_at: now };
  jobs.set(job.id, job);
  launch(job);
  await save();
  return jobs.get(job.id) ?? job;
}

export async function pauseJob(id: string): Promise<LocalJob | null> {
  await ready();
  running.get(id)?.abort.abort();
  return jobs.get(id) ?? null;
}

export async function resumeJob(id: string): Promise<LocalJob | 'not_paused' | null> {
  await ready();
  const job = jobs.get(id);
  if (!job) return null;
  if ((job.status !== 'paused' && job.status !== 'failed') || running.has(id)) return 'not_paused';
  refuseWhileHeld(job, id);
  launch(job);
  await save();
  return jobs.get(id) ?? job;
}

export async function removeJob(id: string): Promise<LocalJob | null> {
  await ready();
  const job = jobs.get(id);
  if (!job) return null;
  const live = running.get(id);
  jobs.delete(id);
  live?.abort.abort();
  await live?.ended;
  await save();
  announce({ type: 'local_job_removed', id });
  return job;
}

export async function activeJob(kind: JobKind, target: string): Promise<LocalJob | null> {
  await ready();
  return holderOf({ kind, target }) ?? null;
}
