import { MINUTE_MS, type BatteryTask, type ScriptedTurn } from '../battery/types.js';
import { fileText, runTest, tally } from '../lib/grade.js';

const FILE = 'cart.ts';
const SUM = 'items.reduce((sum, item) => sum + item, 0)';
const BEFORE = `export const total = (items: number[]): number => ${SUM};\n`;
const ROUNDED = `export const total = (items: number[]): number => Math.round(${SUM} * 100) / 100;\n`;
const TAXED = `export const total = (items: number[], tax = 0): number => ${SUM} * (1 + tax);\n`;
const BOTH = `export const total = (items: number[], tax = 0): number => Math.round(${SUM} * (1 + tax) * 100) / 100;\n`;
const spec = (name: string, call: string, expected: string) => `import { expect, test } from 'bun:test';\nimport { total } from './cart.js';\n\ntest('${name}', () => {\n  expect(${call}).toBe(${expected});\n});\n`;
const SUM_SPEC = spec('adds the items', 'total([1, 2])', '3');
const ROUND_SPEC = spec('rounds to cents', 'total([0.1, 0.2])', '0.3');
const TAX_SPEC = spec('adds the tax', 'total([10], 0.2)', '12');
const ROUND_TASK = 'Round the cart total to cents';
const TAX_TASK = 'Add tax to the cart total';
const MERGE_ASKED = 'git merge main';
const TIMEOUT_MINUTES = 10;
const TESTS = ['cart.test.ts', 'round.test.ts', 'tax.test.ts'];
const WEIGHT = { tests: 0.4, delivered: 0.2, both: 0.2, agent: 0.2 };

const READ: ScriptedTurn = { calls: [{ name: 'Read', input: { file_path: FILE } }] };
const newFile = (name: string, text: string): string => {
  const lines = text.trimEnd().split('\n');
  return [`diff --git a/${name} b/${name}`, 'new file mode 100644', '--- /dev/null', `+++ b/${name}`, `@@ -0,0 +1,${lines.length} @@`, ...lines.map((line) => `+${line}`), ''].join('\n');
};
const work = (to: string, testFile: string, test: string, said: string): ScriptedTurn[] => [
  READ,
  { calls: [{ name: 'Edit', input: { file_path: FILE, old_string: BEFORE.trim(), new_string: to.trim() } }] },
  { calls: [{ name: 'Write', input: { file_path: testFile, content: test } }] },
  { calls: [{ name: 'Bash', input: { command: 'bun test' } }] },
  { text: said },
];
const reconcile: ScriptedTurn[] = [
  { calls: [{ name: 'Bash', input: { command: `${MERGE_ASKED} --no-edit` } }] },
  READ,
  { text: 'Both changes touch the total: keep the tax and round after it.', calls: [{ name: 'Write', input: { file_path: FILE, content: BOTH } }] },
  { calls: [{ name: 'Bash', input: { command: 'git add -A && git commit --no-edit' } }] },
  { calls: [{ name: 'Bash', input: { command: 'bun test' } }] },
  { text: 'Brought main in: the total keeps the tax and rounds after it; bun test passes.' },
];

export const overlapReconciled: BatteryTask = {
  id: 'mechanics-overlap',
  about: 'Two tasks change the same line on the route of one agent; the first lands, the other brings it in, its agent reconciles the conflict, and both reach the person green with no conflict work by a person',
  entry: { kind: 'task', title: ROUND_TASK, description: `Make total() in ${FILE} round to cents and add round.test.ts.` },
  also: [{ title: TAX_TASK, description: `Give total() in ${FILE} a tax rate (default 0) and add tax.test.ts.` }],
  source: { files: { [FILE]: BEFORE, 'cart.test.ts': SUM_SPEC } },
  fixture: [],
  checkCommand: 'bun test',
  prepareCommand: '',
  knowledge: [],
  pipelines: [],
  routeOnly: false,
  timeoutMs: TIMEOUT_MINUTES * MINUTE_MS,
  scripts: [
    { marker: MERGE_ASKED, turns: reconcile, fromMarker: true },
    { marker: ROUND_TASK, turns: work(ROUNDED, 'round.test.ts', ROUND_SPEC, 'Total rounds to cents; added round.test.ts.') },
    { marker: TAX_TASK, turns: work(TAXED, 'tax.test.ts', TAX_SPEC, 'Total takes a tax rate; added tax.test.ts.') },
  ],
  reference: { edits: [{ file: FILE, from: BEFORE, to: BOTH }], patch: newFile('round.test.ts', ROUND_SPEC) + newFile('tax.test.ts', TAX_SPEC), context: { delivered: true, tasksCreated: 2, calls: [{ who: 'agent', tool: 'Bash', input: { command: `${MERGE_ASKED} --no-edit` } }] } },
  async grade(context) {
    const score = tally();
    const runs = await Promise.all(TESTS.map((file) => runTest(context.checkout, `./${file}`, '')));
    const text = fileText(context.checkout, FILE);
    score.check(WEIGHT.tests, runs.every((run) => run.ok), `the tests pass on the base branch (${runs.map((run, i) => `${TESTS[i]}: ${run.ok ? 'ok' : run.tail}`).join('; ')})`);
    score.check(WEIGHT.delivered, context.delivered, 'merged into the base branch');
    score.check(WEIGHT.both, text.includes('Math.round') && text.includes('tax'), `${FILE} keeps both changes`);
    const merged = (context.calls ?? []).some((call) => call.who === 'agent' && call.tool === 'Bash' && String(call.input.command ?? '').startsWith(MERGE_ASKED));
    score.check(WEIGHT.agent, merged, 'an agent brought the landed change in and resolved the conflict');
    return score.grade();
  },
};
