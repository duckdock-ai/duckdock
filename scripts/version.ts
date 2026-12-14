import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const treeFlag = process.argv.find((one) => one.startsWith('--tree='))?.slice('--tree='.length);
const ROOT = treeFlag ? resolve(treeFlag) : resolve(import.meta.dirname, '..');
const PRODUCT = 'package.json';
const MIRRORS = ['desktop/package.json'];
const CHANGELOG = 'CHANGELOG.md';
const UNRELEASED = 'Unreleased';
const RELEASE = /^\d+\.\d+\.\d+$/;
const TAG = /^v(\d+\.\d+\.\d+)(-rc\.(\d+))?$/;
const CANARY = /^\d+\.\d+\.\d+-canary\.\d{12}$/;
const BUMPS = ['major', 'minor', 'patch'] as const;
const JSON_INDENT = 2;

type Bump = (typeof BUMPS)[number];

function refuse(message: string): never {
  process.stderr.write(`version: ${message}\n`);
  process.exit(1);
}

const read = (file: string) => readFileSync(resolve(ROOT, file), 'utf8');
const versionOf = (file: string): string => {
  const value: unknown = JSON.parse(read(file)).version;
  if (typeof value !== 'string') refuse(`${file} has no version`);
  return value;
};

function agreed(): string {
  const product = versionOf(PRODUCT);
  if (!RELEASE.test(product)) refuse(`${PRODUCT} says ${product}, not a version like 0.1.0`);
  for (const mirror of MIRRORS) {
    const own = versionOf(mirror);
    if (own !== product) refuse(`${mirror} says ${own}, ${PRODUCT} says ${product}: run bun scripts/version.ts bump ${product} --apply`);
  }
  return product;
}

function next(current: string, wanted: string): string {
  if (RELEASE.test(wanted)) return wanted;
  if (!BUMPS.includes(wanted as Bump)) refuse(`"${wanted}" is neither major, minor, patch nor a version like 0.2.0`);
  const [major = 0, minor = 0, patch = 0] = current.split('.').map(Number);
  if (wanted === 'major') return `${major + 1}.0.0`;
  if (wanted === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

const isNewer = (candidate: string, current: string) => {
  const a = candidate.split('.').map(Number);
  const b = current.split('.').map(Number);
  for (let i = 0; i < a.length; i += 1) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
};

type Section = { title: string; body: string };

function sections(text: string): { head: string; list: Section[] } {
  const [head = '', ...rest] = text.split(/^## /m);
  return { head, list: rest.map((part) => ({ title: part.split('\n')[0]?.trim() ?? '', body: part.split('\n').slice(1).join('\n').trim() })) };
}

const titleVersion = (title: string) => title.split(' ')[0] ?? '';
const render = (head: string, list: Section[]) => `${head.trimEnd()}\n\n${list.map((one) => `## ${one.title}\n\n${one.body}`.trimEnd()).join('\n\n')}\n`;

function notesFor(version: string): string {
  const found = sections(read(CHANGELOG)).list.find((one) => titleVersion(one.title) === version);
  if (!found) refuse(`${CHANGELOG} has no "## ${version}" section`);
  if (!found.body) refuse(`the "## ${version}" section of ${CHANGELOG} is empty`);
  return found.body;
}

function withManifest(file: string, version: string): string {
  const manifest = JSON.parse(read(file));
  manifest.version = version;
  return `${JSON.stringify(manifest, null, JSON_INDENT)}\n`;
}

function write(apply: boolean, changes: Map<string, string>) {
  for (const [file, text] of changes) {
    process.stdout.write(`${apply ? 'write' : 'would write'} ${file}\n`);
    if (apply) writeFileSync(resolve(ROOT, file), text);
  }
  if (!apply) process.stdout.write('dry run: nothing written; add --apply to write\n');
}

function bump(wanted: string, apply: boolean) {
  const current = agreed();
  const version = next(current, wanted);
  if (version !== current && !isNewer(version, current)) refuse(`${version} is older than ${current}`);
  const { head, list } = sections(read(CHANGELOG));
  const unreleased = list.find((one) => one.title === UNRELEASED);
  if (!unreleased?.body) refuse(`the "## ${UNRELEASED}" section of ${CHANGELOG} is empty: write what changed first`);
  if (list.some((one) => titleVersion(one.title) === version)) refuse(`${CHANGELOG} already has "## ${version}"`);
  const date = new Date().toISOString().slice(0, 'YYYY-MM-DD'.length);
  const released = list.map((one) => (one === unreleased ? { title: `${version} — ${date}`, body: unreleased.body } : one));
  const changes = new Map<string, string>([[CHANGELOG, render(head, [{ title: UNRELEASED, body: '' }, ...released])]]);
  for (const file of [PRODUCT, ...MIRRORS]) changes.set(file, withManifest(file, version));
  process.stdout.write(`${current} -> ${version}\n`);
  write(apply, changes);
}

function parseTag(tag: string) {
  const match = TAG.exec(tag);
  if (!match?.[1]) refuse(`"${tag}" is not a release tag like v0.1.0 or v0.1.0-rc.1`);
  return { core: match[1] };
}

function verify(tag: string, notesFile: string | undefined) {
  const { core } = parseTag(tag);
  const product = agreed();
  if (product !== core) refuse(`the tag ${tag} names ${core}, ${PRODUCT} says ${product}`);
  const notes = notesFor(core);
  if (notesFile) writeFileSync(notesFile, `${notes}\n`);
  process.stdout.write(`version=${core}\n`);
}

function stamp(version: string, apply: boolean) {
  if (RELEASE.test(version)) { const product = agreed(); if (product !== version) refuse(`${version} is not the version of the manifests, ${product}`); }
  else if (!CANARY.test(version)) refuse(`"${version}" is neither a version like 0.1.0 nor a canary like 0.1.1-canary.202612140641`);
  write(apply, new Map([PRODUCT, ...MIRRORS].map((file) => [file, withManifest(file, version)])));
}

const [command, argument, ...rest] = process.argv.slice(2);
const apply = rest.includes('--apply') || argument === '--apply';
const notesFlag = rest.find((one) => one.startsWith('--notes='))?.slice('--notes='.length);

if (command === 'check') process.stdout.write(`version: ${agreed()}\n`);
else if (command === 'bump' && argument) bump(argument, apply);
else if (command === 'verify' && argument) verify(argument, notesFlag);
else if (command === 'notes' && argument) process.stdout.write(`${notesFor(argument)}\n`);
else if (command === 'stamp' && argument) stamp(argument, apply);
else refuse('usage: version.ts check | bump <major|minor|patch|X.Y.Z> [--apply] | verify <vX.Y.Z[-rc.N]> [--notes=<file>] | notes <X.Y.Z> | stamp <X.Y.Z|X.Y.Z-canary.<stamp>> [--apply]; --tree=<folder> reads the manifests and the changelog from that folder');
