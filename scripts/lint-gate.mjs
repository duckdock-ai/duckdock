#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { codeKind, commentLines } from '../server/src/platform/comments.ts';

const ROOT = resolve(import.meta.dirname, '..');
const TARGETS = ['server/src', 'web/src', 'cli/src', 'desktop/src', 'evals/src'];
const OUTPUT_MAX = 64 * 1024 * 1024;
const SILENCER = /(eslint|oxlint)-disable|@ts-(ignore|nocheck|expect-error)/;
const SOURCE = /\.(ts|tsx|mjs)$/;
const COMMENT_TARGETS = [...TARGETS, 'cli/bin', 'scripts'];

function comments() {
  const found = [];
  for (const target of COMMENT_TARGETS) {
    for (const name of readdirSync(resolve(ROOT, target), { recursive: true })) {
      const kind = codeKind(name);
      if (!kind) continue;
      const file = join(target, name);
      for (const line of commentLines(readFileSync(resolve(ROOT, file), 'utf8'), kind)) found.push(`${file}:${line}  a comment`);
    }
  }
  return found;
}

function findings() {
  let out;
  try { out = execFileSync(resolve(ROOT, 'node_modules/.bin/oxlint'), ['-f', 'json', ...TARGETS], { cwd: ROOT, encoding: 'utf8', maxBuffer: OUTPUT_MAX, stdio: ['ignore', 'pipe', 'inherit'] }); }
  catch (e) { if (typeof e.stdout !== 'string' || !e.stdout) throw e; out = e.stdout; }
  return JSON.parse(out).diagnostics.map((d) => `${d.filename}:${d.labels?.[0]?.span?.line ?? '?'}  ${d.code}  ${d.message}`);
}
function silencers() {
  const lines = [];
  for (const target of TARGETS) {
    for (const name of readdirSync(resolve(ROOT, target), { recursive: true })) {
      if (!SOURCE.test(name)) continue;
      const file = join(target, name);
      readFileSync(resolve(ROOT, file), 'utf8').split('\n').forEach((text, i) => { if (SILENCER.test(text)) lines.push(`${file}:${i + 1}  a comment that turns a check off`); });
    }
  }
  return lines;
}

const found = [...findings(), ...silencers(), ...comments()];
for (const line of found) console.error(`  ${line}`);
if (found.length) { console.error(`\nlint: ${found.length} findings. Fix the code; nothing is allowed to stay. Code carries no comments: say it with names, and keep the reasons in docs/.`); process.exit(1); }
console.log('lint: ok');
