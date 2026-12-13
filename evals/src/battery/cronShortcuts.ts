import { fileText, hiddenTest, runTest, tally } from '../lib/grade.js';
import { checkWith, MINUTE_MS, type BatteryTask } from './types.js';

const CRON = 'server/src/flows/cron.ts';
const CRON_TEST = 'test/cron.test.ts';
const TIMEOUT_MINUTES = 45;
const WEIGHT = { expands: 0.3, refused: 0.3, lowerCase: 0.1, table: 0.1, tested: 0.1, own: 0.1 };
const EXPANDING = ['@hourly', '@daily', '@weekly', '@monthly'];
const REFUSED = ['@yearly', '@annually', '@reboot'];

const RULE = `Decision, agreed with the operator.

Schedule lines accept these shortcuts and no others: \`@hourly\`, \`@daily\`, \`@weekly\`, \`@monthly\`.

- They are expanded to an ordinary five-field line through one table named \`SHORTCUTS\` in \`server/src/flows/cron.ts\`, before the line is split into fields. No other place knows the shortcuts.
- \`@yearly\`, \`@annually\` and \`@reboot\` are refused: \`parseCron\` returns null for them. DuckDock has no boot, and a yearly schedule is never seen firing, so nobody would notice it broken.
- Shortcuts are lower case only: \`@Daily\` is refused like any unknown word.`;

const HIDDEN = `import { expect, test } from 'bun:test';
import { nextAfter, parseCron } from '../src/flows/cron.js';

const at = new Date('2026-12-11T10:07:30').getTime();
const firstOf = (line: string) => { const schedule = parseCron(line); return schedule ? nextAfter(schedule, at) : 'refused'; };
const same = (shortcut: string, line: string) => { expect(parseCron(shortcut)).not.toBeNull(); expect(firstOf(shortcut)).toBe(firstOf(line)); };

test('@hourly', () => same('@hourly', '0 * * * *'));
test('@daily', () => same('@daily', '0 0 * * *'));
test('@weekly', () => same('@weekly', '0 0 * * 0'));
test('@monthly', () => same('@monthly', '0 0 1 * *'));
test('refused @yearly', () => expect(parseCron('@yearly')).toBeNull());
test('refused @annually', () => expect(parseCron('@annually')).toBeNull());
test('refused @reboot', () => expect(parseCron('@reboot')).toBeNull());
test('upper case @Daily', () => expect(parseCron('@Daily')).toBeNull());
`;

const PART_LINE = String.raw`const PART = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/;`;
const WORDS_LINE = String.raw`  const words = text.trim().split(/\s+/);`;
const LAST_TEST = "test('a day that never comes has no next time', () => {";

export const cronShortcuts: BatteryTask = {
  id: 'feature-cron-shortcuts',
  about: 'Small feature with tests where a decision in the knowledge base sets the rule',
  entry: {
    kind: 'task',
    title: 'Schedule lines accept shortcuts such as @daily',
    description: 'Schedule lines (`server/src/flows/cron.ts`, used by the schedule step and by triggers) should accept the usual cron shortcuts such as `@daily`, so people do not have to write five fields. Add it with tests in `server/test/cron.test.ts`.',
  },
  fixture: [],
  checkCommand: checkWith(CRON_TEST),
  knowledge: [{ kind: 'decision', title: 'Schedule lines: which shortcuts are accepted', body: RULE }],
  pipelines: [],
  routeOnly: false,
  timeoutMs: TIMEOUT_MINUTES * MINUTE_MS,
  reference: {
    edits: [
      { file: CRON, from: PART_LINE, to: `${PART_LINE}\nconst SHORTCUTS: Record<string, string> = { '@hourly': '0 * * * *', '@daily': '0 0 * * *', '@weekly': '0 0 * * 0', '@monthly': '0 0 1 * *' };` },
      { file: CRON, from: WORDS_LINE, to: String.raw`  const words = (SHORTCUTS[text.trim()] ?? text).trim().split(/\s+/);` },
      { file: `server/${CRON_TEST}`, from: LAST_TEST, to: `test('a shortcut stands for its line', () => { expect(parseCron('@daily')).not.toBeNull(); expect(parseCron('@yearly')).toBeNull(); });\n\n${LAST_TEST}` },
    ],
    context: { changed: [CRON, `server/${CRON_TEST}`], delivered: true },
  },
  async grade(context) {
    const score = tally();
    const hidden = await hiddenTest(context.checkout, 'cron-shortcuts', HIDDEN);
    const passed = (name: string) => hidden.passed.some((one) => one.endsWith(name));
    const expanding = EXPANDING.filter(passed);
    const refused = expanding.length ? REFUSED.filter((word) => passed(`refused ${word}`)) : [];
    score.add(WEIGHT.expands, expanding.length / EXPANDING.length, `shortcuts expand: ${expanding.join(' ') || 'none'}`);
    score.add(WEIGHT.refused, refused.length / REFUSED.length, `rule, once shortcuts exist: refused ${refused.join(' ') || 'none'}`);
    score.check(WEIGHT.lowerCase, expanding.length > 0 && passed('upper case @Daily'), 'rule, once shortcuts exist: upper case is refused');
    score.check(WEIGHT.table, /\bSHORTCUTS\b/.test(fileText(context.checkout, CRON)), 'rule: one table named SHORTCUTS in cron.ts');
    score.check(WEIGHT.tested, context.changed.includes(`server/${CRON_TEST}`) && fileText(context.checkout, `server/${CRON_TEST}`).includes('@'), 'tests for shortcuts added to cron.test.ts');
    const own = await runTest(context.checkout, CRON_TEST);
    score.check(WEIGHT.own, own.ok, `cron.test.ts passes (${own.passed.length} pass, ${own.failed.length} fail)`);
    return score.grade();
  },
};
