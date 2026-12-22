import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';

const ROOT = resolve(import.meta.dirname, '..');
const TESTS = join(ROOT, 'server', 'test');
const KIT = 'kit';
const STANDARD = join(TESTS, KIT, 'standard.json');
const SOURCE = /\.tsx?$/;

const RULES = {
  spawn: { finds: /\bBun\.spawn(Sync)?\(|['"](node:)?child_process['"]/, use: 'start a process through startProcess or fakePrograms in server/test/kit/process.ts' },
  serve: { finds: /\bBun\.serve\(/, use: 'serve a fake outside service through fakeServer in server/test/kit/server.ts' },
  sleep: { finds: /\bBun\.sleep(Sync)?\(|new Promise[^;\n]*setTimeout\(/, use: 'wait for the state with until in server/test/kit/wait.ts, or move time with server/test/kit/clock.ts' },
  tmpdir: { finds: /\btmpdir\(\)/, use: 'make a folder with scratch in server/test/kit/temp.ts, inside the file\'s own root' },
  instance: { finds: /\bstartInstance\b/, use: 'run DuckDock in the test process with startApp in server/test/kit/app.ts' },
} as const;
type Rule = keyof typeof RULES;
const RULE_NAMES = Object.keys(RULES) as Rule[];
const RuleName = z.enum(RULE_NAMES as [Rule, ...Rule[]]);

const Standard = z.object({
  realProcess: z.record(z.string(), z.object({ rules: z.array(RuleName).min(1), why: z.string().min(1) })),
  notMovedYet: z.record(z.string(), z.array(RuleName).min(1)),
});

const files = readdirSync(TESTS, { recursive: true, encoding: 'utf8' })
  .filter((name) => SOURCE.test(name) && !name.startsWith(`${KIT}/`))
  .sort();

const found = new Map<string, Rule[]>();
for (const file of files) {
  const text = readFileSync(join(TESTS, file), 'utf8');
  const broken = RULE_NAMES.filter((rule) => RULES[rule].finds.test(text));
  if (broken.length) found.set(file, broken);
}

const standard = Standard.parse(JSON.parse(readFileSync(STANDARD, 'utf8')));

const problems: string[] = [];
for (const [file, broken] of found) {
  const allowed = new Set<Rule>([...(standard.realProcess[file]?.rules ?? []), ...(standard.notMovedYet[file] ?? [])]);
  for (const rule of broken.filter((one) => !allowed.has(one))) problems.push(`server/test/${file}: ${rule}: ${RULES[rule].use}`);
}
for (const [file, rules] of Object.entries(standard.notMovedYet)) {
  const broken = new Set(found.get(file) ?? []);
  for (const rule of rules.filter((one) => !broken.has(one))) problems.push(`server/test/${file}: ${rule} is listed as not moved yet but the file keeps the standard now: take it off notMovedYet in server/test/kit/standard.json`);
}
for (const [file, { rules }] of Object.entries(standard.realProcess)) {
  const broken = new Set(found.get(file) ?? []);
  for (const rule of rules.filter((one) => !broken.has(one))) problems.push(`server/test/${file}: ${rule} is allowed for a real process but the file does not need it: take it off realProcess in server/test/kit/standard.json`);
}

for (const line of problems) console.error(`  ${line}`);
if (problems.length) {
  console.error(`\ntest standard: ${problems.length} findings. Tests start processes, servers, time and folders only through the kit in server/test/kit (docs/engineering.md §12).`);
  process.exit(1);
}
const pending = Object.keys(standard.notMovedYet).length;
console.log(`test standard: ok (${files.length} files${pending ? `, ${pending} not moved to the kit yet` : ''})`);
