import { expect, test } from 'bun:test';
import { fieldPlay, fieldsPlayed, pointerStep, TRAVEL_MS } from '../../web/src/platform/pace.js';

test('the pointer leaves a field only after it has filled it, even when the dwell is shorter than the travel', () => {
  for (const pace of ['instant', 'normal', 'slow'] as const) {
    const step = pointerStep(fieldPlay('Build the todo app', pace).totalMs);
    expect(step.actsAt).toBe(TRAVEL_MS);
    expect(step.leavesAt).toBeGreaterThanOrEqual(step.actsAt);
  }
});

test('at the instant pace the fields are shown at once, not walked one by one', () => {
  expect(fieldsPlayed('instant')).toBe(false);
  expect(fieldsPlayed('normal')).toBe(true);
  expect(fieldsPlayed('slow')).toBe(true);
});
