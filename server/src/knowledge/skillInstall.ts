import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { readJson } from '../platform/stored.js';
import { threatsIn, type Threat } from './skillGuard.js';
import { dockSkillsDir, skillHead, unmetOf, type Needs, type Unmet } from './skills.js';

const ENTRY = 'SKILL.md';
const ORIGIN_FILE = '.origin.json';
const REPORT_FILE = 'inspection.json';
const TREE = 'tree';
const MAX_SET_SKILLS = 40;
const MAX_SKILL_FILES = 64;
const MAX_FILE_BYTES = 524_288;
const MAX_SKILL_BYTES = 4_194_304;
const MAX_DEPTH = 6;
const BINARY_PROBE_BYTES = 8000;
const CLONE_TIMEOUT_MS = 120_000;
const CLONE_OUTPUT_BYTES = 1_048_576;
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const REMOTE = /^(https:\/\/|ssh:\/\/|git@)/;
const BROWSED = /^(https:\/\/[^/]+\/[^/]+\/[^/#]+?)(?:\.git)?\/(?:-\/)?tree\/([^/]+)(?:\/(.+))?$/;

export const FINDING = { threat: 'threat', link: 'link', binary: 'binary', large: 'large', many: 'many' } as const;
export interface Finding { file: string; kind: (typeof FINDING)[keyof typeof FINDING]; threat?: Threat }
export type CandidateState = 'new' | 'update' | 'edited' | 'taken' | 'unnamed';
export interface Candidate {
  name: string; description: string; folder: string;
  files: { path: string; bytes: number; sha: string }[];
  findings: Finding[];
  unmet: Unmet[];
  state: CandidateState;
}
export interface Inspection { id: string; source: string; ref: string; path: string; commit: string; at: number; skills: Candidate[] }
export class InstallRefused extends Error { constructor(public reason: 'source' | 'fetch' | 'empty' | 'many' | 'gone' | 'unsafe' | 'taken' | 'edited', detail = '') { super(detail || reason); } }

const originShape = z.object({ source: z.string(), ref: z.string().default(''), path: z.string().default(''), commit: z.string().default(''), at: z.number(), files: z.record(z.string(), z.string()) });
export type SkillOrigin = z.infer<typeof originShape>;

const quarantine = () => join(DUCKDOCK_HOME, 'quarantine');
const held = (id: string) => join(quarantine(), id);
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

function located(source: string, ref: string, path: string): { remote: string | null; folder: string; ref: string; path: string } {
  const text = source.trim();
  const browsed = text.match(BROWSED);
  if (browsed) return { remote: browsed[1] ?? '', folder: '', ref: ref || (browsed[2] ?? ''), path: path || (browsed[3] ?? '') };
  if (REMOTE.test(text)) return { remote: text, folder: '', ref, path };
  const folder = text.startsWith('~') ? join(homedir(), text.slice(1)) : text;
  if (!isAbsolute(folder) || !existsSync(folder) || !lstatSync(folder).isDirectory()) throw new InstallRefused('source');
  return { remote: null, folder, ref: '', path };
}

function cloned(remote: string, ref: string, into: string): Promise<string> {
  const args = ['-c', 'core.hooksPath=/dev/null', 'clone', '--depth', '1', '--no-tags', ...(ref ? ['--branch', ref] : []), '--', remote, into];
  const quiet = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  return new Promise((done, fail) => {
    execFile('git', args, { env: quiet, timeout: CLONE_TIMEOUT_MS, maxBuffer: CLONE_OUTPUT_BYTES }, (err, _out, stderr) => {
      if (err) { fail(new InstallRefused('fetch', (stderr || err.message).trim())); return; }
      execFile('git', ['-C', into, 'rev-parse', 'HEAD'], (failed, commit) => { if (failed) fail(new InstallRefused('fetch', failed.message)); else done(commit.trim()); });
    });
  });
}

function skillFolders(dir: string, depth = 0, out: string[] = []): string[] {
  if (depth > MAX_DEPTH || out.length > MAX_SET_SKILLS) return out;
  if (existsSync(join(dir, ENTRY))) { out.push(dir); return out; }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && !entry.isSymbolicLink() && !entry.name.startsWith('.') && entry.name !== 'node_modules') skillFolders(join(dir, entry.name), depth + 1, out);
  }
  return out;
}

interface Walked { files: Candidate['files']; findings: Finding[]; total: number }
function walked(root: string, dir = root, got: Walked = { files: [], findings: [], total: 0 }): Walked {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    const path = relative(root, full);
    if (entry.isSymbolicLink()) { got.findings.push({ file: path, kind: FINDING.link }); continue; }
    if (entry.isDirectory()) { walked(root, full, got); continue; }
    if (got.files.length >= MAX_SKILL_FILES) { if (!got.findings.some((f) => f.kind === FINDING.many)) got.findings.push({ file: path, kind: FINDING.many }); continue; }
    const bytes = readFileSync(full);
    got.total += bytes.length;
    got.files.push({ path, bytes: bytes.length, sha: sha(bytes) });
    if (bytes.length > MAX_FILE_BYTES || got.total > MAX_SKILL_BYTES) got.findings.push({ file: path, kind: FINDING.large });
    else if (bytes.subarray(0, BINARY_PROBE_BYTES).includes(0)) got.findings.push({ file: path, kind: FINDING.binary });
    else got.findings.push(...threatsIn(bytes.toString('utf8')).map((threat): Finding => ({ file: path, kind: FINDING.threat, threat })));
  }
  return got;
}

export function originOf(dir: string): SkillOrigin | null {
  const file = join(dir, ORIGIN_FILE);
  return existsSync(file) ? readJson(readFileSync(file, 'utf8'), originShape.nullable(), null) : null;
}
export function editedSince(dir: string, origin: SkillOrigin): boolean {
  const now = new Map(walked(dir).files.filter((f) => f.path !== ORIGIN_FILE).map((f) => [f.path, f.sha]));
  return now.size !== Object.keys(origin.files).length || Object.entries(origin.files).some(([path, hash]) => now.get(path) !== hash);
}

function stateOf(name: string, source: string): CandidateState {
  if (!NAME.test(name)) return 'unnamed';
  const dir = join(dockSkillsDir(), name);
  if (!existsSync(dir)) return 'new';
  const origin = originOf(dir);
  if (origin?.source !== source) return 'taken';
  return editedSince(dir, origin) ? 'edited' : 'update';
}

function candidate(tree: string, folder: string, source: string): Candidate {
  const head = skillHead(readFileSync(join(folder, ENTRY), 'utf8'));
  const { files, findings } = walked(folder);
  const name = head.name || folder.split(sep).pop() || '';
  return { name, description: head.description, folder: relative(tree, folder), files, findings, unmet: unmetOf(head.needs as Needs), state: stateOf(name, source) };
}

export async function inspect(at: { source: string; ref: string; path: string }): Promise<Inspection> {
  const where = located(at.source, at.ref, at.path);
  const id = randomUUID();
  const tree = join(held(id), TREE);
  mkdirSync(held(id), { recursive: true });
  try {
    const commit = where.remote ? await cloned(where.remote, where.ref, tree) : (cpSync(where.folder, tree, { recursive: true, verbatimSymlinks: true }), '');
    rmSync(join(tree, '.git'), { recursive: true, force: true });
    const root = resolve(tree, where.path);
    if (root !== tree && !root.startsWith(tree + sep)) throw new InstallRefused('source');
    if (!existsSync(root)) throw new InstallRefused('empty');
    const folders = skillFolders(root);
    if (!folders.length) throw new InstallRefused('empty');
    if (folders.length > MAX_SET_SKILLS) throw new InstallRefused('many');
    const source = where.remote ?? where.folder;
    const report: Inspection = { id, source, ref: where.ref, path: where.path, commit, at: Date.now(), skills: folders.map((folder) => candidate(tree, folder, source)) };
    writeFileSync(join(held(id), REPORT_FILE), JSON.stringify(report));
    return report;
  } catch (e) {
    rmSync(held(id), { recursive: true, force: true });
    throw e;
  }
}

const reportShape = z.custom<Inspection>((value) => typeof value === 'object' && value !== null && 'skills' in value);
function reportOf(id: string): Inspection {
  const file = join(held(id), REPORT_FILE);
  const report = /^[0-9a-f-]{36}$/.test(id) && existsSync(file) ? readJson(readFileSync(file, 'utf8'), reportShape.nullable(), null) : null;
  if (!report) throw new InstallRefused('gone');
  return report;
}

export function discard(id: string): void {
  if (/^[0-9a-f-]{36}$/.test(id)) rmSync(held(id), { recursive: true, force: true });
}

const installable = (skill: Candidate, overwrite: boolean) => !skill.findings.length && (skill.state === 'new' || skill.state === 'update' || (skill.state === 'edited' && overwrite));

export function install(id: string, names: string[], overwrite: boolean): string[] {
  const report = reportOf(id);
  const wanted = report.skills.filter((skill) => !names.length || names.includes(skill.name));
  const unsafe = wanted.find((skill) => skill.findings.length);
  if (unsafe) throw new InstallRefused('unsafe', unsafe.name);
  const taken = wanted.find((skill) => skill.state === 'taken' || skill.state === 'unnamed');
  if (taken) throw new InstallRefused('taken', taken.name);
  const edited = wanted.find((skill) => !installable(skill, overwrite));
  if (edited) throw new InstallRefused('edited', edited.name);
  for (const skill of wanted) {
    const from = join(held(id), TREE, skill.folder);
    const into = join(dockSkillsDir(), skill.name);
    rmSync(into, { recursive: true, force: true });
    for (const file of skill.files) { mkdirSync(dirname(join(into, file.path)), { recursive: true }); writeFileSync(join(into, file.path), readFileSync(join(from, file.path))); }
    const origin: SkillOrigin = { source: report.source, ref: report.ref, path: skill.folder, commit: report.commit, at: Date.now(), files: Object.fromEntries(skill.files.map((f) => [f.path, f.sha])) };
    writeFileSync(join(into, ORIGIN_FILE), JSON.stringify(origin));
  }
  discard(id);
  return wanted.map((skill) => skill.name);
}
