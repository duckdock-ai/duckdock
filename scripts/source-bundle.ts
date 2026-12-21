import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const BUNDLE = 'DuckDock-source.tar.gz';
const SUMS = 'SHA256SUMS';
const ROOT = resolve(import.meta.dir, '..');

const [folder, ...flags] = process.argv.slice(2);
if (!folder) {
  console.error('usage: bun scripts/source-bundle.ts <folder> [--sums]');
  process.exit(1);
}
const out = resolve(folder);
mkdirSync(out, { recursive: true });

const listed = Bun.spawnSync(['git', 'ls-files', '-z'], { cwd: ROOT });
if (listed.exitCode !== 0) throw new Error(`git ls-files exited with ${listed.exitCode}`);
const packed = Bun.spawnSync(['tar', '--null', '-T', '-', '-czf', '-'], { cwd: ROOT, stdin: listed.stdout, stdout: 'pipe', stderr: 'inherit' });
if (packed.exitCode !== 0) throw new Error(`tar exited with ${packed.exitCode}`);
writeFileSync(join(out, BUNDLE), packed.stdout);
console.log(`source bundle: ${join(out, BUNDLE)}`);

if (flags.includes('--sums')) {
  const sum = createHash('sha256').update(readFileSync(join(out, BUNDLE))).digest('hex');
  writeFileSync(join(out, SUMS), `${sum}  ${BUNDLE}\n`);
}
