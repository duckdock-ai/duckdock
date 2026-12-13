#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { MAX_BYTES, isSecretFile, secretsIn } from './secrets.mjs';

const CONFLICT = /^(<{7} |={7}$|>{7} )/m;

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * MAX_BYTES });
const tracked = process.argv.includes('--tracked');
const listed = tracked ? git('ls-files', '-z') : git('diff', '--cached', '--name-only', '--diff-filter=ACM', '-z');
const files = listed.split('\0').filter(Boolean);
const problems = [];
for (const file of files) {
  if (isSecretFile(file)) { problems.push(`${file}: a file of secrets`); continue; }
  const size = Number(git('cat-file', '-s', `:${file}`).trim());
  if (size > MAX_BYTES) { problems.push(`${file}: ${Math.round(size / 1024)} KB, over ${MAX_BYTES / 1024} KB`); continue; }
  const text = git('show', `:${file}`);
  if (text.includes('\0')) continue;
  for (const what of secretsIn(text)) problems.push(`${file}: looks like ${what}`);
  if (CONFLICT.test(text) && !file.endsWith('.md')) problems.push(`${file}: conflict markers`);
}
if (problems.length) { console.error(`${tracked ? 'Found in the tracked files' : 'Not committed'}:\n  ${problems.join('\n  ')}`); process.exit(1); }
if (tracked) console.log(`secrets: ok (${files.length} files)`);
