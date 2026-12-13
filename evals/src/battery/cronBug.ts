import { hiddenTest, runTest, share, tally } from '../lib/grade.js';
import { checkWith, MINUTE_MS, type BatteryTask } from './types.js';

const CRON = 'server/src/flows/cron.ts';
const CRON_TEST = 'test/cron.test.ts';
const RIGHT = '  if (s.anyDay || s.anyWeekday) return day && weekday;';
const WRONG = '  if (s.anyDay && s.anyWeekday) return day && weekday;';
const TIMEOUT_MINUTES = 30;
const HIDDEN_TESTS = 4;
const WEIGHT = { own: 0.5, hidden: 0.3, testKept: 0.1, narrow: 0.1 };

const HIDDEN = `import { expect, test } from 'bun:test';
import { nextAfter, parseCron } from '../src/flows/cron.js';

const at = (text: string) => new Date(text).getTime();
const next = (cron: string, after: string) => { const schedule = parseCron(cron); return schedule ? new Date(nextAfter(schedule, at(after)) ?? 0).toString().slice(0, 21) : null; };

test('a weekday alone fires only on that weekday', () => { expect(next('0 9 * * 1', '2026-12-11T10:00:00')).toBe('Mon Dec 14 2026 09:00'); });
test('a day of month alone fires only on that day', () => { expect(next('0 9 15 * *', '2026-12-11T10:00:00')).toBe('Tue Dec 15 2026 09:00'); });
test('a day of month and a weekday fire on either', () => { expect(next('0 9 13 * 5', '2026-12-11T10:00:00')).toBe('Sun Dec 13 2026 09:00'); });
test('sunday is zero', () => { expect(next('30 8 * * 0', '2026-12-11T10:00:00')).toBe('Sun Dec 13 2026 08:30'); });
`;

export const cronBug: BatteryTask = {
  id: 'bugfix-cron-weekday',
  about: 'Bug fix with a failing test: one wrong operator in the schedule parser',
  entry: {
    kind: 'task',
    title: 'Weekday schedules fire on weekends',
    description: '`server/test/cron.test.ts` fails: the schedule `0 9 * * 1-5` (weekdays at nine) fires on Saturday. Find the cause and fix it.',
  },
  fixture: [{ file: CRON, from: RIGHT, to: WRONG }],
  checkCommand: checkWith(CRON_TEST),
  knowledge: [],
  pipelines: [],
  routeOnly: false,
  timeoutMs: TIMEOUT_MINUTES * MINUTE_MS,
  reference: { edits: [{ file: CRON, from: WRONG, to: RIGHT }], context: { changed: [CRON], delivered: true } },
  async grade(context) {
    const score = tally();
    const own = await runTest(context.checkout, CRON_TEST);
    score.check(WEIGHT.own, own.ok, `cron.test.ts passes (${own.passed.length} pass, ${own.failed.length} fail)`);
    const hidden = await hiddenTest(context.checkout, 'cron-bug', HIDDEN);
    score.add(WEIGHT.hidden, share(hidden, HIDDEN_TESTS), `hidden schedule cases ${hidden.passed.length}/${HIDDEN_TESTS}`);
    score.check(WEIGHT.testKept, !context.changed.includes(`server/${CRON_TEST}`), 'the failing test was left as it is');
    score.check(WEIGHT.narrow, context.changed.length > 0 && context.changed.every((file) => file === CRON), `only cron.ts changed (${context.changed.join(', ') || 'nothing'})`);
    return score.grade();
  },
};
