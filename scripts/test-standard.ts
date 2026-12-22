import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';

const ROOT = resolve(import.meta.dirname, '..');
const TESTS = join(ROOT, 'server', 'test');
const KIT = 'kit';
const STANDARD = join(TESTS, KIT, 'standard.json');
const SOURCE = /\.tsx?$/;
const MOST_MS = 30_000;
const LIMIT_AFTER_BODY = /^\s*\}\)?, *([A-Z][A-Z0-9_]*_MS|\d[\d_]*)\);?$/gm;
const LIMIT_ON_ONE_LINE = /^\s*(?:test|it|describe|beforeAll|beforeEach|afterAll|afterEach)\b.*, *([A-Z][A-Z0-9_]*_MS|\d[\d_]*)\);?$/gm;
const NUMBER = /^\d[\d_]*$/;
const KIT_IMPORT = /^import \{([^}]*)\} from '\.\/kit\/([\w.]+)\.js';$/gm;

const RULES = {
  spawn: { finds: /\bBun\.spawn(Sync)?\(|['"](node:)?child_process['"]/, use: 'start a process through startProcess or fakePrograms in server/test/kit/process.ts' },
  serve: { finds: /\bBun\.serve\(/, use: 'serve a fake outside service through fakeServer in server/test/kit/server.ts' },
  sleep: { finds: /\bBun\.sleep(Sync)?\(|new Promise[^;\n]*setTimeout\(/, use: 'wait for the state with until in server/test/kit/wait.ts, or move time with server/test/kit/clock.ts' },
  tmpdir: { finds: /\btmpdir\(\)/, use: 'make a folder with scratch in server/test/kit/temp.ts, inside the file\'s own root' },
  instance: { finds: /\bstartInstance\b/, use: 'run DuckDock in the test process with startApp in server/test/kit/app.ts' },
  network: { finds: /\bopenNetwork\(/, use: 'serve an outside service from fakeServer or scriptedModel in server/test/kit; only a live test reaches the internet' },
} as const;
type Rule = keyof typeof RULES;
const RULE_NAMES = Object.keys(RULES) as Rule[];
const RuleName = z.enum(RULE_NAMES as [Rule, ...Rule[]]);

const Standard = z.object({
  realProcess: z.record(z.string(), z.object({ rules: z.array(RuleName).min(1), why: z.string().min(1) })),
  longLimit: z.record(z.string(), z.object({ withinMs: z.number().int().positive(), why: z.string().min(1) })),
});

const numberOf = (text: string): number => Number(text.replaceAll('_', ''));

function constantsOf(text: string): Map<string, string> {
  const named = new Map<string, string>();
  for (const [, name, value] of text.matchAll(/^(?:export )?const ([A-Z][A-Z0-9_]*) = ([^;]+);$/gm)) if (name && value) named.set(name, value.trim());
  return named;
}

function kitConstants(text: string): Map<string, string> {
  const named = new Map<string, string>();
  for (const [, names, module] of text.matchAll(KIT_IMPORT)) {
    if (!names || !module) continue;
    const kit = constantsOf(readFileSync(join(TESTS, KIT, `${module}.ts`), 'utf8'));
    for (const name of names.split(',').map((one) => one.trim())) {
      const value = kit.get(name);
      if (value !== undefined) named.set(name, value);
    }
  }
  return named;
}

function limitsOf(text: string): { limit: string; ms: number | null }[] {
  const named = new Map([...kitConstants(text), ...constantsOf(text)]);
  const resolve = (limit: string): number | null => {
    const value = NUMBER.test(limit) ? limit : named.get(limit);
    return value !== undefined && NUMBER.test(value) ? numberOf(value) : null;
  };
  const found = [...text.matchAll(LIMIT_AFTER_BODY), ...text.matchAll(LIMIT_ON_ONE_LINE)].map(([, limit]) => limit ?? '');
  return [...new Set(found)].map((limit) => ({ limit, ms: resolve(limit) }));
}

const files = readdirSync(TESTS, { recursive: true, encoding: 'utf8' })
  .filter((name) => SOURCE.test(name) && !name.startsWith(`${KIT}/`))
  .sort();

const standard = Standard.parse(JSON.parse(readFileSync(STANDARD, 'utf8')));

const problems: string[] = [];
const found = new Map<string, Rule[]>();
const longest = new Map<string, number>();
for (const file of files) {
  const text = readFileSync(join(TESTS, file), 'utf8');
  const broken = RULE_NAMES.filter((rule) => RULES[rule].finds.test(text));
  if (broken.length) found.set(file, broken);
  const allowedMs = standard.longLimit[file]?.withinMs ?? MOST_MS;
  for (const { limit, ms } of limitsOf(text)) {
    if (ms === null) problems.push(`server/test/${file}: limit: ${limit} is not a number named in the file or the kit, so its length cannot be checked`);
    else if (ms > allowedMs) problems.push(`server/test/${file}: limit: ${limit} is ${ms} ms, above ${allowedMs} ms: make the work smaller, move time with fakeClock, or list the file in longLimit in server/test/kit/standard.json with the reason`);
    else longest.set(file, Math.max(longest.get(file) ?? 0, ms));
  }
}
for (const [file, broken] of found) {
  const allowed = new Set<Rule>(standard.realProcess[file]?.rules ?? []);
  for (const rule of broken.filter((one) => !allowed.has(one))) problems.push(`server/test/${file}: ${rule}: ${RULES[rule].use}`);
}
for (const [file, { rules }] of Object.entries(standard.realProcess)) {
  const broken = new Set(found.get(file) ?? []);
  for (const rule of rules.filter((one) => !broken.has(one))) problems.push(`server/test/${file}: ${rule} is allowed for a real process but the file does not need it: take it off realProcess in server/test/kit/standard.json`);
}
for (const [file, { withinMs }] of Object.entries(standard.longLimit)) {
  const needs = longest.get(file) ?? 0;
  if (needs <= MOST_MS) problems.push(`server/test/${file}: longLimit is not needed, every limit in the file is at most ${MOST_MS} ms: take it off longLimit in server/test/kit/standard.json`);
  else if (needs < withinMs) problems.push(`server/test/${file}: longLimit allows ${withinMs} ms but the longest limit in the file is ${needs} ms: lower it in server/test/kit/standard.json`);
}

for (const line of problems) console.error(`  ${line}`);
if (problems.length) {
  console.error(`\ntest standard: ${problems.length} findings. Tests start processes, servers, time, folders and the network only through the kit in server/test/kit, and a test's limit is at most ${MOST_MS} ms unless listed (docs/engineering.md §12).`);
  process.exit(1);
}
console.log(`test standard: ok (${files.length} files)`);
