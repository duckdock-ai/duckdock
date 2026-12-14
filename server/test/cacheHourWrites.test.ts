import { expect, test } from 'bun:test';
import { pulseMeter } from '../src/agents/pulse.js';
import { optionsFor } from '../src/agents/adapters/claude.js';
import type { RunSpec } from '../src/agents/adapters/types.js';

type Taken = Parameters<ReturnType<typeof pulseMeter>['take']>[0];
const start = (written: number, split?: { ephemeral_1h_input_tokens: number; ephemeral_5m_input_tokens: number }) => ({ type: 'message_start', message: { usage: { input_tokens: 2, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: written, cache_creation: split ?? null } } }) as unknown as Taken;

test('a run counts the cache it wrote for an hour as the usage reports it', () => {
  const meter = pulseMeter(0);
  meter.take(start(1000, { ephemeral_1h_input_tokens: 300, ephemeral_5m_input_tokens: 700 }));
  meter.take(start(500, { ephemeral_1h_input_tokens: 500, ephemeral_5m_input_tokens: 0 }));
  expect(meter.pulse().cacheWriteHour).toBe(800);
});

test('without the split, a run counts its writes by the lifetime it asked for', () => {
  const hourly = pulseMeter(0, true);
  hourly.take(start(1000));
  expect(hourly.pulse().cacheWriteHour).toBe(1000);
  const keyed = pulseMeter(0, false);
  keyed.take(start(1000));
  expect(keyed.pulse().cacheWriteHour).toBe(0);
});

const runSpec = (resumed?: boolean): RunSpec => ({ cwd: '/nowhere', prompt: '', systemPrompt: '', model: '', maxTurns: 1, sessionId: null, abort: new AbortController(), env: {}, tools: {}, guard: () => ({ allow: true }), waitsOnPerson: () => true, ...(resumed === undefined ? {} : { resumedAfterPerson: resumed }) });
const ttlOf = (spec: RunSpec) => { const options = optionsFor(spec, { seen: new Set(), noticed: false }); return typeof options.settings === 'object' ? options.settings.promptCacheTtl : undefined; };

test('a task run keeps its cache five minutes even before a person step, and an hour only when it resumes after a person', () => {
  expect(ttlOf(runSpec())).toBe('5m');
  expect(ttlOf(runSpec(false))).toBe('5m');
  expect(ttlOf(runSpec(true))).toBe('1h');
});
