import { expect, test } from 'bun:test';
import { nextAfter, parseCron } from '../src/flows/cron.js';

const at = (text: string) => new Date(text).getTime();
const next = (cron: string, after: string) => { const schedule = parseCron(cron); return schedule ? new Date(nextAfter(schedule, at(after)) ?? 0).toString().slice(0, 21) : null; };

test('a schedule line names the next minute it fires', () => {
  expect(next('0 9 * * 1-5', '2026-12-11T10:00:00')).toBe('Mon Dec 14 2026 09:00');
  expect(next('*/15 * * * *', '2026-12-11T10:07:30')).toBe('Fri Dec 11 2026 10:15');
  expect(next('30 18 1 * *', '2026-12-11T10:00:00')).toBe('Fri Jan 01 2027 18:30');
  expect(next('0 0 13 * 5', '2026-12-11T10:00:00')).toBe('Sun Dec 13 2026 00:00');
  expect(next('0 9 * * *', '2026-12-11T09:00:00')).toBe('Sat Dec 12 2026 09:00');
});

test('what is not a schedule line is refused', () => {
  for (const line of ['', 'daily', '60 9 * * *', '0 24 * * *', '0 9 * *', '0 9 * * 7', '5-1 * * * *', '*/0 * * * *', '0 9 * * * *']) expect(parseCron(line)).toBeNull();
});

test('a day that never comes has no next time', () => {
  const never = parseCron('0 0 31 2 *');
  expect(never && nextAfter(never, at('2026-12-11T10:00:00'))).toBeNull();
});
