import { expect, test } from 'bun:test';
import { durationOf } from '../../web/src/platform/duration.js';

const MINUTES_IN_HOUR = 60;
const TWENTY_TWO_MINUTES = 22;
const ALMOST_AN_HOUR = 59.8;

test('a time under an hour is told in minutes, not rounded up to an hour', () => {
  expect(durationOf(TWENTY_TWO_MINUTES / MINUTES_IN_HOUR)).toEqual({ unit: 'minutes', value: TWENTY_TWO_MINUTES });
  expect(durationOf(0)).toEqual({ unit: 'minutes', value: 1 });
  expect(durationOf(ALMOST_AN_HOUR / MINUTES_IN_HOUR)).toEqual({ unit: 'hours', value: 1 });
  expect(durationOf(5.4)).toEqual({ unit: 'hours', value: 5 });
  expect(durationOf(36)).toEqual({ unit: 'days', value: 1.5 });
});
