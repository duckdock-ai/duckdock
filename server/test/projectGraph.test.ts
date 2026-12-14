import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codeGraph } from '../src/models/codeGraph.js';
import { findingsOf, projectGraph } from '../src/models/projectGraph.js';
import { FINDING, UNIT_KIND, type CodeGraph, type CodeUnit } from '../src/models/codeGraph.shared.js';
import { git } from '../src/platform/git.js';
import { areaOf } from '../src/models/codeMap.shared.js';

const area = (name: string) => areaOf(`src/${name}/x.ts`).id;
const unit = (file: string, name: string, lines = 3): CodeUnit => ({ id: `${file}#${name}`, file, name, kind: UNIT_KIND.function, line: 1, end: lines, head: '', entry: false });
const graphOf = (units: CodeUnit[], uses: [CodeUnit, CodeUnit][]): CodeGraph => ({ units, uses: uses.map(([from, to]) => ({ from: from.id, to: to.id })), analysed: true, missing: [] });

test('a loop between areas names the uses that hold it on its weaker side', () => {
  const run = unit('src/flows/run.ts', 'run');
  const step = unit('src/flows/step.ts', 'step');
  const save = unit('src/db/save.ts', 'save');
  const load = unit('src/db/load.ts', 'load');
  const found = projectGraph(graphOf([run, step, save, load], [[run, save], [step, save], [save, run], [load, run], [run, load]]));
  const loop = found.findings.find((finding) => finding.kind === FINDING.loop);
  expect(loop?.ids).toEqual([area('db'), area('flows')]);
  expect(loop?.via).toEqual([{ from: save.id, to: run.id }, { from: load.id, to: run.id }]);
});

test('a function only tests use is unused and marked tested; one nothing uses is unused and unmarked', () => {
  const kept = unit('src/flows/kept.ts', 'kept');
  const tried = unit('src/flows/tried.ts', 'tried');
  const left = unit('src/flows/left.ts', 'left');
  const check = unit('test/tried.test.ts', 'check');
  const main = { ...unit('src/main.ts', 'main'), entry: true };
  const unused = findingsOf(graphOf([kept, tried, left, check, main], [[main, kept], [check, tried]]), FINDING.unused).findings;
  expect(unused).toEqual([{ kind: FINDING.unused, ids: [tried.id], count: 3, tested: true }, { kind: FINDING.unused, ids: [left.id], count: 3 }]);
});

test('every finding of a kind is listed when asked by kind, past the overview limit', () => {
  const units = Array.from({ length: 50 }, (_, i) => unit(`src/area/f${i}.ts`, `f${i}`));
  const graph = graphOf(units, []);
  expect(projectGraph(graph).hidden.unused).toBe(10);
  expect(findingsOf(graph, FINDING.unused).findings).toHaveLength(50);
});

test('methods of a class that extends or implements another are reached through it, so they are not unused', async () => {
  const root = mkdtempSync(join(tmpdir(), 'graph-'));
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true, target: 'es2022', module: 'esnext' }, include: ['src'] }));
  writeFileSync(join(root, 'src/guard.ts'), [
    'class Base { protected caught(e: unknown): string { return String(e); } }',
    'export class Guard extends Base { caught(e: unknown): string { return `!${String(e)}`; } }',
    'export class Plain { forgotten(): number { return 1; } }',
  ].join('\n'));
  await git(root, 'init', '-q');
  await git(root, 'add', '-A');
  const unused = findingsOf(await codeGraph(root, undefined, null), FINDING.unused).findings.flatMap((finding) => finding.ids);
  expect(unused).toContain('src/guard.ts#Plain.forgotten');
  expect(unused).not.toContain('src/guard.ts#Guard.caught');
});
