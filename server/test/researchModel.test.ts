import { expect, test } from 'bun:test';
import { forgetSettingsStartingWith } from '../src/db.js';
import { serviceRun, serviceModelSet } from '../src/settings/config.js';
import { MOVE_REASON, moveReasonOf } from '../src/flows/researchModel.js';
import { run, type Actor } from '../src/platform/command.js';

const operator: Actor = { kind: 'operator' };
const task = { model: 'claude-sonnet-5-5', connectionId: 'task-account' };
const reported = { summary: 'found', checks: [], criteria: [], unfinished: '' };
const finished = { ok: true, outcome: { result: reported } as never };

test('the research role runs on a small model until a person empties it, and then on the model of the agent', () => {
  forgetSettingsStartingWith('service_research');
  expect(serviceRun('research', task)).toEqual({ model: 'haiku', connectionId: 'task-account' });
  run(serviceModelSet, { role: 'research', model: '', connection_id: '' }, operator);
  expect(serviceRun('research', task)).toEqual(task);
  forgetSettingsStartingWith('service_research');
});

test('a small research run moves up for the web, for turns, for a missing report and for a failure, and for nothing else', () => {
  expect(moveReasonOf({ ...finished })).toBeNull();
  expect(moveReasonOf({ ...finished, webRead: true })).toBe(MOVE_REASON.web);
  expect(moveReasonOf({ ...finished, outOfTurns: 40 })).toBe(MOVE_REASON.turns);
  expect(moveReasonOf({ ok: true, outcome: { result: null } as never })).toBe(MOVE_REASON.noReport);
  expect(moveReasonOf({ ok: false, outcome: { result: null } as never })).toBe(MOVE_REASON.failed);
  expect(moveReasonOf({ ok: false, limited: true, outcome: { result: null } as never })).toBeNull();
  expect(moveReasonOf({ ok: false, refused: 'no key', outcome: { result: null } as never })).toBeNull();
});
