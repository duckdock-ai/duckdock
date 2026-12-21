import { MINUTE_MS, smallChangeSteps, type BatteryTask } from '../battery/types.js';
import { fileText, runTest, tally } from '../lib/grade.js';
import { overlapReconciled } from './overlap.js';

const FILE = 'greet.ts';
const TEST = 'greet.test.ts';
const WRONG = 'Helo';
const RIGHT = 'Hello';
const ROUTE = 'Mechanics';
const TIMEOUT_MINUTES = 5;
const TOOLS = ['Read', 'Edit', 'Bash'];
const WEIGHT = { test: 0.3, delivered: 0.2, narrow: 0.1, route: 0.1, tool: 0.1 };
const greeting = (word: string) => `export const greet = (name: string): string => \`${word}, \${name}!\`;\n`;
const SPEC = `import { expect, test } from 'bun:test';\nimport { greet } from './greet.js';\n\ntest('greets by name', () => {\n  expect(greet('Ada')).toBe('Hello, Ada!');\n});\n`;

export const greetFix: BatteryTask = {
  id: 'mechanics-greet',
  about: 'A scripted model reads a file, edits it and runs the tests through DuckDock\'s own loop; the pipeline checks, waits for a person and merges',
  entry: { kind: 'task', title: 'Fix the greeting', description: `${TEST} fails: the greeting says "${WRONG}". Fix ${FILE}.`, pipeline: ROUTE },
  source: { files: { [FILE]: greeting(WRONG), [TEST]: SPEC } },
  fixture: [],
  checkCommand: 'bun test',
  prepareCommand: '',
  knowledge: [],
  pipelines: [{ name: ROUTE, purpose: 'A small fix seen whole: one work step, the check, a person, the merge.', steps: smallChangeSteps() }],
  routeOnly: false,
  timeoutMs: TIMEOUT_MINUTES * MINUTE_MS,
  script: [
    { calls: [{ name: 'Read', input: { file_path: FILE } }] },
    { text: 'The greeting is misspelt.', calls: [{ name: 'Edit', input: { file_path: FILE, old_string: WRONG, new_string: RIGHT } }] },
    { calls: [{ name: 'Bash', input: { command: 'bun test' } }] },
    { text: `Fixed the greeting in ${FILE}; bun test passes.` },
  ],
  reference: { edits: [{ file: FILE, from: WRONG, to: RIGHT }], context: { changed: [FILE], delivered: true, route: ROUTE, tools: { Read: 1, Edit: 1, Bash: 1 } } },
  async grade(context) {
    const score = tally();
    const run = await runTest(context.checkout, TEST, '');
    score.check(WEIGHT.test, fileText(context.checkout, FILE).length > 0 && run.ok, `the test passes${run.ok ? '' : `: ${run.tail}`}`);
    score.check(WEIGHT.delivered, context.delivered, 'merged into the base branch');
    score.check(WEIGHT.narrow, context.changed.length === 1 && context.changed[0] === FILE, `only ${FILE} changed (${context.changed.join(', ') || 'nothing'})`);
    score.check(WEIGHT.route, context.route === ROUTE, `the ${ROUTE} pipeline ran (${context.route ?? 'no task'})`);
    for (const tool of TOOLS) score.check(WEIGHT.tool, (context.tools[tool] ?? 0) > 0, `the loop ran ${tool} (${context.tools[tool] ?? 0})`);
    return score.grade();
  },
};

export const suite: BatteryTask[] = [greetFix, overlapReconciled];
