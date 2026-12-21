import { expect, test } from 'bun:test';
import { DownloadPaused } from '../src/local/download.js';
import { listJobs, pauseJob, rateOf, registerRunner, removeJob, resumeJob, startJob, type JobControl } from '../src/local/jobs.js';

const TOTAL = 100;
const HALF = 50;
const WINDOW_START = 0;
const TWO_SECONDS = 2_000;
const TEN_SECONDS = 10_000;
const BYTES_PER_SECOND = 25;
const SECONDS_LEFT = 2;
const SETTLE_TIMEOUT_MS = 5_000;

async function settled(id: string, status: string) {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  for (;;) {
    const job = (await listJobs()).find((one) => one.id === id);
    if (job?.status === status) return job;
    if (Date.now() > deadline) throw new Error(`job ${id} did not become ${status}`);
    await Bun.sleep(1);
  }
}

test('a speed and a time left appear only when they can be measured honestly', () => {
  expect(rateOf([[WINDOW_START, 0]], HALF, TOTAL)).toEqual({ rate: null, left: null });
  expect(rateOf([[WINDOW_START, 0], [WINDOW_START + 1, HALF]], HALF, TOTAL)).toEqual({ rate: null, left: null });
  expect(rateOf([[WINDOW_START, 0], [TWO_SECONDS, HALF]], HALF, TOTAL)).toEqual({ rate: BYTES_PER_SECOND, left: SECONDS_LEFT });
  expect(rateOf([[WINDOW_START, HALF], [TEN_SECONDS, HALF]], HALF, TOTAL)).toEqual({ rate: null, left: null });
});

test('a download pauses keeping its record, resumes as the same job, and finishes', async () => {
  let attempts = 0;
  registerRunner('model', async (_target: string, control: JobControl) => {
    attempts += 1;
    control.progress(HALF, TOTAL);
    if (attempts === 1) await new Promise<void>((resolve) => control.signal.addEventListener('abort', () => resolve(), { once: true })).then(() => { throw new DownloadPaused('paused'); });
    control.progress(TOTAL, TOTAL);
  });
  const job = await startJob('model', 'pause-me');
  expect((await startJob('model', 'pause-me')).id).toBe(job.id);
  await pauseJob(job.id);
  const paused = await settled(job.id, 'paused');
  expect(paused.done_bytes).toBe(HALF);
  expect(await resumeJob(job.id)).not.toBe('not_paused');
  const done = await settled(job.id, 'done');
  expect(done).toMatchObject({ done_bytes: TOTAL, phase: 'done' });
  expect(await resumeJob(job.id)).toBe('not_paused');
});

test('a failed download keeps the reason and a cancelled one leaves the list', async () => {
  registerRunner('engine', () => Promise.reject(new Error('the disk vanished')));
  const job = await startJob('engine', 'metal');
  expect((await settled(job.id, 'failed')).error).toBe('the disk vanished');
  await removeJob(job.id);
  expect((await listJobs()).some((one) => one.id === job.id)).toBe(false);
});

test('cancelling a one-go setup deletes the part of its model already downloaded, as cancelling a download does', async () => {
  const { partialSourcesOf } = await import('../src/local/downloadCommands.js');
  const { LOCAL_CATALOG } = await import('../src/local/catalog.js');
  const entry = LOCAL_CATALOG[0];
  if (!entry) throw new Error('the catalog is empty');
  expect(partialSourcesOf({ kind: 'setup', target: entry.id }).map((one) => one.url)).toEqual(partialSourcesOf({ kind: 'model', target: entry.id }).map((one) => one.url));
  expect(partialSourcesOf({ kind: 'setup', target: entry.id }).length).toBeGreaterThan(0);
});

test('two jobs never work on the same files: a setup, a download and an engine install of the same thing wait for each other', async () => {
  const { localModelDelete } = await import('../src/local/downloadCommands.js');
  const { LOCAL_CATALOG } = await import('../src/local/catalog.js');
  const { run } = await import('../src/platform/command.js');
  const holdUntilStopped = (_target: string, control: JobControl) => new Promise<void>((resolve) => control.signal.addEventListener('abort', () => resolve(), { once: true }));
  for (const kind of ['model', 'setup', 'engine'] as const) registerRunner(kind, (target, control) => holdUntilStopped(target, control).then(() => { throw new DownloadPaused('paused'); }));
  const model = LOCAL_CATALOG[0]?.id ?? '';
  const setup = await startJob('setup', model);
  await expect(startJob('model', model)).rejects.toThrow('same files');
  await expect(startJob('engine', 'cpu')).rejects.toThrow('same files');
  await expect(run(localModelDelete, { model_id: model }, { kind: 'operator' })).rejects.toThrow('downloading');
  const other = await startJob('model', 'another-model');
  await pauseJob(other.id);
  await settled(other.id, 'paused');
  await expect(startJob('setup', 'another-setup')).rejects.toThrow('same files');
  await pauseJob(setup.id);
  await settled(setup.id, 'paused');
  const download = await startJob('model', model);
  await expect(resumeJob(setup.id)).rejects.toThrow('same files');
  await removeJob(download.id);
  for (const job of [setup, other]) await removeJob(job.id);
});

test('a cancelled download tells the screens it is gone, so its progress row does not stay', async () => {
  const { onAnnounced } = await import('../src/platform/bus.js');
  registerRunner('engine', (_target: string, control: JobControl) => new Promise<void>((_done, failed) => control.signal.addEventListener('abort', () => failed(new Error('aborted')), { once: true })));
  const job = await startJob('engine', 'cancel-me');
  const gone: string[] = [];
  const stop = onAnnounced({ local_job_removed: ({ id }) => gone.push(id) });
  await removeJob(job.id);
  stop();
  expect(gone).toEqual([job.id]);
});
