import { z } from 'zod';
import { command, state, type Instance } from '../duckdock.js';
import { setMode } from '../drive.js';
import { MINUTE_MS, smallChangeSteps, type BatteryTask, type ScriptedCall, type ScriptedPart, type ScriptedTurn } from '../battery/types.js';
import { runTest, share, tally, type GradeContext, type MadeTask } from '../lib/grade.js';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { QueueFacts } from '../lib/queue.js';

const ROUTE = 'Queue change';
const CHECK = 'bun test';
const TIMEOUT_MINUTES = 40;
const MAX_APPROVALS = 60;
const MIN_TASKS = 15;
const MAX_ATTENTION = 2;
const HIDDEN = 'test/eval-hidden-queue.test.ts';
const ROOT = '';
const OWN_TASK = '# Task: ';
const WEIGHT = { tasks: 0.15, planned: 0.1, behaviour: 0.3, order: 0.2, conflicts: 0.1, attention: 0.15 };

interface Piece { key: string; name: string; module: string; from: string; to: string; call: string; expected: string; needs: string[]; about: string }

const STRINGS = 'strings';
const NUMBERS = 'numbers';
type Named = Pick<Piece, 'key' | 'module' | 'name' | 'about'>;
const piece = (named: Named, change: Pick<Piece, 'from' | 'to'>, checked: Pick<Piece, 'call' | 'expected'>, needs: string[] = []): Piece => ({ ...named, ...change, ...checked, needs });
const body = (name: string, signature: string, from: string, to: string) => ({ from: `export const ${name} = ${signature} => ${from};`, to: `export const ${name} = ${signature} => ${to};` });

export const PIECES: Piece[] = [
  piece({ key: 'Q01', module: STRINGS, name: 'capitalize', about: 'upper-case the first letter' }, body('capitalize', '(text: string): string', 'text', 'text.charAt(0).toUpperCase() + text.slice(1)'), { call: 'capitalize("duck")', expected: '"Duck"' }),
  piece({ key: 'Q02', module: STRINGS, name: 'reverse', about: 'reverse the text' }, body('reverse', '(text: string): string', 'text', '[...text].reverse().join("")'), { call: 'reverse("abc")', expected: '"cba"' }),
  piece({ key: 'Q03', module: STRINGS, name: 'truncate', about: 'cut the text to size with an ellipsis' }, body('truncate', '(text: string, size: number): string', 'text', 'text.length > size ? text.slice(0, size) + "…" : text'), { call: 'truncate("pond", 2)', expected: '"po…"' }),
  piece({ key: 'Q04', module: STRINGS, name: 'countWords', about: 'count the words' }, body('countWords', '(text: string): number', '0', 'text.split(/\\s+/).filter(Boolean).length'), { call: 'countWords("a duck swims")', expected: '3' }),
  piece({ key: 'Q05', module: NUMBERS, name: 'clamp', about: 'keep the value between low and high' }, body('clamp', '(value: number, low: number, high: number): number', 'value', 'Math.min(Math.max(value, low), high)'), { call: 'clamp(12, 0, 10)', expected: '10' }),
  piece({ key: 'Q06', module: NUMBERS, name: 'roundTo', about: 'round to the given digits' }, body('roundTo', '(value: number, digits: number): number', 'value', 'Number(value.toFixed(digits))'), { call: 'roundTo(1.256, 2)', expected: '1.26' }),
  piece({ key: 'Q07', module: NUMBERS, name: 'isEven', about: 'say whether the number is even' }, body('isEven', '(value: number): boolean', 'false', 'value % 2 === 0'), { call: 'isEven(4)', expected: 'true' }),
  piece({ key: 'Q08', module: NUMBERS, name: 'sum', about: 'add the numbers up' }, body('sum', '(values: number[]): number', '0', 'values.reduce((total, value) => total + value, 0)'), { call: 'sum([1, 2, 3])', expected: '6' }),
  piece({ key: 'Q09', module: 'colors', name: 'hexOf', about: 'write the colour as #rrggbb' }, body('hexOf', '(r: number, g: number, b: number): string', '""', '"#" + [r, g, b].map((part) => part.toString(16).padStart(2, "0")).join("")'), { call: 'hexOf(255, 0, 128)', expected: '"#ff0080"' }),
  piece({ key: 'Q10', module: 'arrays', name: 'chunk', about: 'split the list into pieces of size' }, body('chunk', '(items: number[], size: number): number[][]', '[]', 'Array.from({ length: Math.ceil(items.length / size) }, (_, at) => items.slice(at * size, at * size + size))'), { call: 'chunk([1, 2, 3], 2)', expected: '[[1, 2], [3]]' }),
  piece({ key: 'Q11', module: 'paths', name: 'basename', about: 'give the last part of the path' }, body('basename', '(path: string): string', 'path', 'path.split("/").pop() ?? path'), { call: 'basename("/a/b/c.txt")', expected: '"c.txt"' }),
  piece({ key: 'Q12', module: 'money', name: 'cents', about: 'turn an amount into whole cents' }, body('cents', '(amount: number): number', '0', 'Math.round(amount * 100)'), { call: 'cents(1.23)', expected: '123' }),
  piece({ key: 'Q13', module: 'time', name: 'pad', about: 'pad the number to two digits' }, body('pad', '(value: number): string', 'String(value)', 'String(value).padStart(2, "0")'), { call: 'pad(7)', expected: '"07"' }),
  piece({ key: 'Q14', module: 'objects', name: 'pick', about: 'keep only the given keys' }, body('pick', '(source: Record<string, number>, keys: string[]): Record<string, number>', '({})', 'Object.fromEntries(keys.filter((key) => key in source).map((key) => [key, source[key] ?? 0]))'), { call: 'pick({ a: 1, b: 2 }, ["a"])', expected: '{ a: 1 }' }),
  piece({ key: 'Q15', module: 'slug', name: 'slugify', about: 'make a lower-case slug joined by dashes' }, body('slugify', '(text: string): string', 'text', 'text.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")'), { call: 'slugify("Hello World")', expected: '"hello-world"' }),
  piece({ key: 'Q16', module: 'url', name: 'urlFor', about: 'build the post address from the slug' }, body('urlFor', '(title: string): string', '"/posts/" + title', '"/posts/" + slugify(title)'), { call: 'urlFor("Hello World")', expected: '"/posts/hello-world"' }, ['Q15']),
  piece({ key: 'Q17', module: 'feed', name: 'feedLink', about: 'build the full feed link from the post address' }, body('feedLink', '(title: string): string', 'title', '"https://example.org" + urlFor(title)'), { call: 'feedLink("Hello World")', expected: '"https://example.org/posts/hello-world"' }, ['Q16']),
  piece({ key: 'Q18', module: 'config', name: 'config', about: 'set the host to localhost and the port to 8080' }, { from: 'export const config = { host: "", port: 0 };', to: 'export const config = { host: "localhost", port: 8080 };' }, { call: 'config', expected: '{ host: "localhost", port: 8080 }' }),
  piece({ key: 'Q19', module: 'server', name: 'address', about: 'give host:port from the config' }, body('address', '(): string', '""', 'config.host + ":" + config.port'), { call: 'address()', expected: '"localhost:8080"' }, ['Q18']),
  piece({ key: 'Q20', module: 'client', name: 'baseUrl', about: 'give the http address from the config' }, body('baseUrl', '(): string', '""', '"http://" + config.host + ":" + config.port'), { call: 'baseUrl()', expected: '"http://localhost:8080"' }, ['Q18']),
];

const IMPORTS: Record<string, string> = { url: 'import { slugify } from "./slug.js";\n\n', feed: 'import { urlFor } from "./url.js";\n\n', server: 'import { config } from "./config.js";\n\n', client: 'import { config } from "./config.js";\n\n' };
const srcOf = (module: string) => `src/${module}.ts`;
const testOf = (one: Piece) => `test/${one.name}.test.ts`;
const titleOf = (one: Piece) => `[${one.key}] ${one.name}: ${one.about}`;
const expectation = (one: Piece) => `  expect(${one.call}).toEqual(${one.expected});`;
const testText = (one: Piece) => `import { expect, test } from "bun:test";\nimport { ${one.name} } from "../src/${one.module}.js";\n\ntest("${one.name}", () => {\n${expectation(one)}\n});\n`;

function sources(): Record<string, string> {
  const files: Record<string, string> = { 'test/base.test.ts': 'import { expect, test } from "bun:test";\n\ntest("the kit loads", () => {\n  expect(typeof "kit").toBe("string");\n});\n', 'package.json': '{ "name": "text-kit", "private": true, "type": "module" }\n' };
  for (const one of PIECES) {
    const file = srcOf(one.module);
    files[file] = `${files[file] ?? IMPORTS[one.module] ?? ''}${files[file] ? '\n' : ''}${one.from}\n`;
  }
  return files;
}

const hiddenText = () => `import { expect, test } from "bun:test";\n${PIECES.map((one) => `import { ${one.name} } from "../src/${one.module}.js";`).join('\n')}\n\n${PIECES.map((one) => `test("${one.key}", () => {\n${expectation(one)}\n});`).join('\n\n')}\n`;

const REQUEST = 'Fill in the text kit. In src/strings.ts make capitalize, reverse, truncate and countWords do what their names say, and in src/numbers.ts clamp, roundTo, isEven and sum. Fill in hexOf, chunk, basename, cents, pad and pick in their own files. Make slugify real, then make urlFor use it, then feedLink use urlFor. Set config to localhost:8080, then make address and baseUrl read it. Every function gets its own test file under test/. One task per function, each waiting for the ones it builds on; make them and start them.';

const depthOf = (one: Piece): number => Math.max(0, ...one.needs.map((key) => 1 + depthOf(PIECES.find((p) => p.key === key) ?? one)));
const byDepth = (depth: number) => PIECES.filter((one) => depthOf(one) === depth);
const DEPTHS = [...new Set(PIECES.map(depthOf))].sort((a, b) => a - b);

const createCall = (one: Piece): ScriptedCall => ({
  name: 'create_task',
  input: {
    title: titleOf(one), objective: `${one.name} should ${one.about}.`, deliver: `The change to ${srcOf(one.module)} and ${testOf(one)}.`, write_scope: `${srcOf(one.module)}, ${testOf(one)}`, check: CHECK,
    description: `In ${srcOf(one.module)} make ${one.name} ${one.about}, and add ${testOf(one)} for it.`, route_reason: `${ROUTE} fits a small change to files.`, changes_files: true,
    ...(one.needs.length ? { needs: one.needs.map((key) => `{{task:${titleOf(PIECES.find((p) => p.key === key) ?? one)}}}`) } : {}),
  },
});

const leadTurns = (): ScriptedTurn[] => [...DEPTHS.map((depth): ScriptedTurn => ({ calls: byDepth(depth).map(createCall) })), { text: `Made ${PIECES.length} tasks, one per function; the ones that build on others wait for them.` }];

const workerTurns = (one: Piece): ScriptedTurn[] => [
  { calls: [{ name: 'Read', input: { file_path: srcOf(one.module) } }] },
  { calls: [{ name: 'Edit', input: { file_path: srcOf(one.module), old_string: one.from, new_string: one.to } }, { name: 'Write', input: { file_path: testOf(one), content: testText(one) } }] },
  { calls: [{ name: 'Bash', input: { command: CHECK } }] },
  { calls: [{ name: 'report_result', input: { summary: `${one.name} now does what it says, with ${testOf(one)}.`, checks: [{ command: CHECK, passed: true }], unfinished: 'nothing', also_changed: 'nothing', unverified: 'nothing' } }] },
  { text: `${one.name} is done.` },
];

const scripts = (): ScriptedPart[] => [{ marker: REQUEST, turns: leadTurns() }, ...[...DEPTHS].reverse().flatMap((depth) => byDepth(depth).map((one) => ({ marker: `${OWN_TASK}${titleOf(one)}`, turns: workerTurns(one) })))];

async function setUp(instance: Instance, projectId: string) {
  const pipeline = (await state(instance)).pipelines.find((p) => p.name === ROUTE);
  if (pipeline) await command(instance, 'project.update', { id: projectId, pipeline_id: pipeline.id }, z.unknown());
  await setMode(instance, projectId, 'auto');
}

const work = (context: GradeContext): MadeTask[] => context.made.tasks.filter((t) => t.kind !== 'epic');
const queueNote = (q: QueueFacts | undefined, say: (q: QueueFacts) => string) => (q ? say(q) : 'no queue was recorded');

async function grade(context: GradeContext) {
  const score = tally();
  const made = work(context);
  const q = context.queue;
  score.add(WEIGHT.tasks, made.length / MIN_TASKS, `tasks made: ${made.length} (at least ${MIN_TASKS})`);
  const planned = made.filter((t) => t.needs.length > 0).length;
  const dependent = PIECES.filter((one) => one.needs.length).length;
  score.add(WEIGHT.planned, planned / dependent, `tasks that wait for others: ${planned} of ${dependent}`);
  writeFileSync(join(context.checkout, HIDDEN), hiddenText());
  const run = await runTest(context.checkout, HIDDEN, ROOT);
  score.add(WEIGHT.behaviour, share(run, PIECES.length), `functions that work on the base branch: ${run.passed.length} of ${PIECES.length}`);
  score.check(WEIGHT.order, !!q && q.deps_checked > 0 && q.deps_broken.length === 0, queueNote(q, (x) => `no task started before the tasks it needs were done (${x.deps_checked} checked${x.deps_broken.length ? `; ${x.deps_broken.join('; ')}` : ''})`));
  score.check(WEIGHT.conflicts, !!q && q.conflicts_left === 0, queueNote(q, (x) => `every conflict settled without the person (${x.conflicts} conflicts, ${x.conflicts_by_agent} by the agent, ${x.conflicts_left} left)`));
  score.check(WEIGHT.attention, !!q && q.attention <= MAX_ATTENTION, queueNote(q, (x) => `the person was asked beyond accepting at most ${MAX_ATTENTION} times (${x.attention}: ${x.asks} questions, waits ${JSON.stringify(x.waits)})`));
  return score.grade();
}

const referenceMade = (): MadeTask[] => PIECES.map((one) => ({ id: one.key, project: 'text-kit', title: titleOf(one), description: '', objective: '', kind: 'task', parent: null, needs: one.needs, writes: true, delivers: true, route: ROUTE, started: true, followUp: false, changesFiles: true, pages: 0, skills: [], criteria: [] }));
const referenceQueue = (): QueueFacts => ({ tasks: PIECES.length, done: PIECES.length, dependent: PIECES.filter((one) => one.needs.length).length, deps_checked: PIECES.flatMap((one) => one.needs).length, deps_broken: [], conflicts: 0, conflicts_by_agent: 0, conflicts_left: 0, asks: 0, for_me: PIECES.length, attention: 0, waits: { accept: PIECES.length } });

export const twentyTasks: BatteryTask = {
  id: 'queue-twenty-tasks',
  about: 'One request the lead splits into twenty tasks on a small repository: independent ones, chains that wait for each other, and several that change the same files; measures the person\'s attention, conflicts, order, time and tokens',
  entry: { kind: 'chat', text: REQUEST },
  source: { files: sources() },
  fixture: [],
  checkCommand: CHECK,
  prepareCommand: '',
  knowledge: [],
  pipelines: [{ name: ROUTE, purpose: 'A small change to files: one work step, the check, a person, the merge.', steps: smallChangeSteps() }],
  routeOnly: false,
  maxApprovals: MAX_APPROVALS,
  setUp,
  timeoutMs: TIMEOUT_MINUTES * MINUTE_MS,
  scripts: scripts(),
  reference: { edits: PIECES.map((one) => ({ file: srcOf(one.module), from: one.from, to: one.to })), context: { made: { tasks: referenceMade(), proposed: [], calls: [], held: [], schedules: [] }, queue: referenceQueue(), delivered: true } },
  grade,
};

export const suite: BatteryTask[] = [twentyTasks];
