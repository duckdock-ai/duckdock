import { expect, test } from 'bun:test';
import { afterOf, beforeOf, keptBeatOf, progressOf, STEP_BEATS } from '../../web/src/shell/firstRunBeats.js';

test('every step goes on to the next one and back to the one before, done or not', () => {
  expect(afterOf('welcome')).toBe('model');
  expect(afterOf('model')).toBe('project');
  expect(afterOf('project')).toBe('knowledge');
  expect(afterOf('start')).toBeNull();
  expect(beforeOf('model')).toBe('welcome');
  expect(beforeOf('welcome')).toBeNull();
});

test('the progress has one segment per step after the welcome: done ones, the one shown and the ones ahead', () => {
  const done = { model: true, project: false, knowledge: false };
  expect(progressOf('project', done)).toEqual(STEP_BEATS.map((beat) => (beat === 'model' ? 'done' : beat === 'project' ? 'current' : 'ahead')));
  expect(progressOf('knowledge', { model: false, project: false, knowledge: false })[0]).toBe('skipped');
});

test('a person who comes back starts where they left off, and a beat that is gone starts from the welcome', () => {
  expect(keptBeatOf('knowledge')).toBe('knowledge');
  expect(keptBeatOf('nowhere')).toBeUndefined();
  expect(keptBeatOf(null)).toBeUndefined();
});

test('the model setup is the effort of the lead agent: higher quality thinks harder, lower cost thinks less, and any other effort is neither', async () => {
  const { MODEL_SETUPS, modelSetupOf, patchOf } = await import('../../web/src/shell/modelSetup.js');
  expect(MODEL_SETUPS).toEqual(['quality', 'cost']);
  expect(patchOf('quality')).toEqual({ chat_effort: 'high' });
  expect(patchOf('cost')).toEqual({ chat_effort: 'low' });
  expect(modelSetupOf('high')).toBe('quality');
  expect(modelSetupOf('low')).toBe('cost');
  expect(modelSetupOf('')).toBeNull();
  expect(modelSetupOf('max')).toBeNull();
});
