#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const TARGETS = ['server/src', 'web/src', 'cli/src', 'desktop/src', 'evals/src'];
const MIN_LINES = 2;
const MIN_TOKENS = 50;

const out = mkdtempSync(join(tmpdir(), 'duckdock-dup-'));
let copies;
try {
  execFileSync(resolve(ROOT, 'node_modules/.bin/jscpd'), [...TARGETS, '--min-lines', String(MIN_LINES), '--min-tokens', String(MIN_TOKENS), '--reporters', 'json', '--silent', '--output', out], { cwd: ROOT, stdio: 'ignore' });
  copies = JSON.parse(readFileSync(join(out, 'jscpd-report.json'), 'utf8')).duplicates;
} finally { rmSync(out, { recursive: true, force: true }); }

for (const d of copies) console.error(`  ${d.firstFile.name}:${d.firstFile.start} = ${d.secondFile.name}:${d.secondFile.start}  (${d.lines} lines)`);
if (copies.length) { console.error(`\ndup: ${copies.length} copies. Reuse the original; nothing is allowed to stay.`); process.exit(1); }
console.log('dup: ok');
