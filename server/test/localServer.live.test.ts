import { afterAll, expect, test } from 'bun:test';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { download, DownloadFailed } from '../src/local/download.js';
import { chooseBackends, installEngine } from '../src/local/engine.js';
import { modelsDir, partialsDir, runtimesDir } from '../src/local/localHome.js';
import { planModels, writePresets } from '../src/local/presets.js';
import { routerJson, serverView, startEngineServer, stopEngineServer, stopOrphan, touch, unloadModel } from '../src/local/server.js';
import { machineFacts } from '../src/platform/machine.js';
import { readJson } from '../src/platform/stored.js';
import { z } from 'zod';
import { openNetwork } from './kit/network.js';

const LIVE = process.env.DUCKDOCK_LOCAL_LIVE === '1';
if (LIVE) openNetwork();
const TINY = { url: 'https://huggingface.co/ggml-org/tiny-llamas/resolve/99dd1a73db5a37100bd4ae633f4cfce6560e1567/stories260K.gguf', sha256: '047bf46455a544931cff6fef14d7910154c56afbc23ab1c5e56a72e69912c04b' };
const TINY_ID = 'stories260K';
const LIVE_TIMEOUT_MS = 600_000;
const DEAD_OWNER = 2_147_483_646;

afterAll(async () => { await stopEngineServer(); });

async function fetched<T>(work: () => Promise<T>): Promise<T | string> {
  try { return await work(); } catch (error) {
    if (error instanceof DownloadFailed && (error.reason === 'network' || error.reason === 'refused')) return `skipped: ${error.message}`;
    throw error;
  }
}

test.skipIf(!LIVE)('the pinned engine serves a downloaded model, answers through its key, unloads it and stops', async () => {
  const facts = await machineFacts();
  const vendor = facts.gpus[0]?.vendor ?? 'none';
  const backend = chooseBackends(vendor === 'nvidia' ? 'other' : vendor, null).order.at(-1);
  expect(backend).toBeDefined();
  if (!backend) return;
  const engine = await fetched(() => installEngine(backend, { signal: new AbortController().signal }));
  const model = await fetched(() => download([{ ...TINY, dest: join(modelsDir(), `${TINY_ID}.gguf`) }], { partials: partialsDir(), signal: new AbortController().signal }));
  if (typeof engine === 'string' || typeof model === 'string') { process.stderr.write(`${typeof engine === 'string' ? engine : String(model)}\n`); return; }
  const planned = await planModels(facts);
  expect(planned.map((one) => one.id)).toContain(TINY_ID);
  await writePresets(planned);
  const view = await startEngineServer(engine);
  expect(view).toMatchObject({ status: 'running', error: '' });
  expect(JSON.stringify(await routerJson('/models'))).toContain(TINY_ID);
  const port = serverView().port ?? 0;
  expect((await touch(port, TINY_ID)).ok).toBe(true);
  expect(await fetch(`http://127.0.0.1:${port}/v1/models`).then((r) => r.status)).toBe(401);
  expect(await unloadModel(TINY_ID)).toBe(true);
  await stopEngineServer();
  expect(serverView().status).toBe('off');
  expect(await fetch(`http://127.0.0.1:${port}/health`).catch(() => null)).toBeNull();
}, LIVE_TIMEOUT_MS);

test.skipIf(!LIVE)('an engine left behind by a DuckDock that died is stopped at the next start', async () => {
  const facts = await machineFacts();
  const vendor = facts.gpus[0]?.vendor ?? 'none';
  const backend = chooseBackends(vendor === 'nvidia' ? 'other' : vendor, null).order.at(-1);
  if (!backend) return;
  const engine = await fetched(() => installEngine(backend, { signal: new AbortController().signal }));
  if (typeof engine === 'string') { process.stderr.write(`${engine}\n`); return; }
  await writePresets(await planModels(facts));
  const view = await startEngineServer(engine);
  expect(view.status).toBe('running');
  const file = join(runtimesDir(), 'server.json');
  const record = readJson(await readFile(file, 'utf8'), z.record(z.string(), z.unknown()), {});
  await writeFile(file, JSON.stringify({ ...record, owner_pid: DEAD_OWNER }));
  expect(await stopOrphan()).toBe('stopped');
  await stopEngineServer();
}, LIVE_TIMEOUT_MS);
