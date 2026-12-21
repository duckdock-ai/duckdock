import { expect, test } from 'bun:test';
import { IDLE_UNLOAD_MS, sweepIdle, type Router } from '../src/local/idle.js';

const START = 1_000_000;
const HALF = IDLE_UNLOAD_MS / 2;
const QUIET = 'llamacpp:requests_processing 0\n';
const WORKING = 'llamacpp:requests_processing 1\n';

function router(state: { status: string; slots: unknown; metrics: string | null }) {
  const unloaded: string[] = [];
  const fake: Router = {
    models: async () => ({ model: state.status }),
    slots: async () => state.slots,
    metrics: async () => state.metrics,
    unload: async (model) => { unloaded.push(model); state.status = 'unloaded'; return true; },
  };
  return { fake, unloaded };
}

test('a model with no work for fifteen minutes leaves memory, and work in between restarts its clock', async () => {
  const state = { status: 'loaded', slots: [{ is_processing: false }], metrics: QUIET };
  const { fake, unloaded } = router(state);
  const since = new Map<string, number>();
  expect(await sweepIdle(fake, since, START)).toEqual([]);
  expect(await sweepIdle(fake, since, START + HALF)).toEqual([]);
  state.metrics = WORKING;
  expect(await sweepIdle(fake, since, START + HALF + 1)).toEqual([]);
  state.metrics = QUIET;
  expect(await sweepIdle(fake, since, START + IDLE_UNLOAD_MS)).toEqual([]);
  expect(await sweepIdle(fake, since, START + IDLE_UNLOAD_MS * 2)).toEqual(['model']);
  expect(unloaded).toEqual(['model']);
});

test('a probe that fails is neither work nor rest: the clock keeps running and nothing is unloaded on it alone', async () => {
  const state = { status: 'loaded', slots: [{ is_processing: false }], metrics: QUIET as string | null };
  const { fake, unloaded } = router(state);
  const since = new Map<string, number>();
  await sweepIdle(fake, since, START);
  state.metrics = null;
  expect(await sweepIdle(fake, since, START + IDLE_UNLOAD_MS + 1)).toEqual([]);
  state.metrics = QUIET;
  expect(await sweepIdle(fake, since, START + IDLE_UNLOAD_MS + 2)).toEqual(['model']);
  expect(unloaded).toEqual(['model']);
});

test('a model in a busy slot or not loaded at all is left alone', async () => {
  const busy = router({ status: 'loaded', slots: [{ is_processing: true }], metrics: QUIET });
  const since = new Map<string, number>();
  await sweepIdle(busy.fake, since, START);
  expect(await sweepIdle(busy.fake, since, START + IDLE_UNLOAD_MS * 2)).toEqual([]);
  const resting = router({ status: 'unloaded', slots: [], metrics: QUIET });
  expect(await sweepIdle(resting.fake, new Map(), START + IDLE_UNLOAD_MS * 2)).toEqual([]);
});

const TEXT = 'text_model';
const VISION = 'mmproj';
const HALF_DONE = 0.5;
test('a model loading into memory reports one percent across its stages that never goes backwards, and a finished load clears it', async () => {
  const { applyEvent, compositePercent, freshLoads, STALE_LOAD_MS } = await import('../src/local/loadProgress.js');
  const walk = [compositePercent([TEXT, VISION], TEXT, 0), compositePercent([TEXT, VISION], TEXT, HALF_DONE), compositePercent([TEXT, VISION], TEXT, 1), compositePercent([TEXT, VISION], VISION, HALF_DONE), compositePercent([TEXT, VISION], VISION, 1)];
  expect(walk).toEqual([...walk].sort((a, b) => a - b));
  expect(walk.at(-1)).toBe(100);
  const snapshot = new Map();
  applyEvent(snapshot, 'data: {"model":"m","event":"model_status","data":{"status":"loading"}}', START);
  expect(snapshot.get('m')).toMatchObject({ percent: null });
  applyEvent(snapshot, `data: {"model":"m","event":"model_status","data":{"status":"loading","progress":{"stages":["${TEXT}"],"current":"${TEXT}","value":${HALF_DONE}}}}`, START);
  expect(snapshot.get('m')).toMatchObject({ percent: 50 });
  applyEvent(snapshot, 'data: {"model":"m","event":"model_status","data":{"status":"loaded"}}', START);
  expect(snapshot.has('m')).toBe(false);
  applyEvent(snapshot, 'data: {"model":"n","event":"model_status","data":{"status":"loading"}}', START);
  expect(freshLoads(snapshot, START + STALE_LOAD_MS + 1)).toEqual({});
});
