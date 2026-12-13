import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { PHASE_COLOURS } from '../shapes/statechart.shared.js';
import { jsonNode, parseJson } from '../platform/stored.js';

export const MANIFEST_SUFFIX = '.model.json';
export const MAX_MODELS = 20;
const MAX_DEPTH = 4;
const MAX_PATH_CHARS = 300;
const MAX_TITLE_CHARS = 160;
const MAX_SENTENCE_CHARS = 400;
const STAMP_CHARS = 16;
const INDENT = 2;

const file = z.string().min(1).max(MAX_PATH_CHARS);
const MAX_NAME_DEPTH = 4;
const MAX_NAME_RULES = 200;
const MAX_REGIONS = 8;
const word = z.string().min(1).max(MAX_TITLE_CHARS);
const nameRule = z.object({ when: z.record(z.string(), z.string()), name: z.array(word).min(1).max(MAX_NAME_DEPTH), phase: word.optional() });
export type NameRule = z.infer<typeof nameRule>;
const nameRules = z.array(nameRule).max(MAX_NAME_RULES);
const viewShape = z.object({
  states: nameRules.optional(),
  regions: z.record(word, nameRules).refine((r) => Object.keys(r).length <= MAX_REGIONS).optional(),
  phases: z.record(word, z.enum(PHASE_COLOURS)).default({}),
});
const manifestShape = z.object({
  title: z.string().min(1).max(MAX_TITLE_CHARS),
  spec: file,
  config: file,
  rules: z.record(z.string(), z.string().min(1).max(MAX_SENTENCE_CHARS)),
  steps: z.record(z.string(), z.string().min(1).max(MAX_TITLE_CHARS)).default({}),
  shows: z.array(z.string().min(1)).default([]),
  view: viewShape.optional(),
  covers: z.array(file).min(1),
  synced: z.record(z.string(), z.string()).default({}),
});
export type Manifest = z.infer<typeof manifestShape>;
export interface Model { path: string; dir: string; manifest: Manifest }
export type Read = Model | { path: string; fault: string };

export function inside(root: string, path: string): string | null {
  const base = resolve(root);
  const target = resolve(base, path);
  return target === base || target.startsWith(base + sep) ? target : null;
}

function walk(dir: string, depth: number, out: string[]): string[] {
  if (depth > MAX_DEPTH || out.length >= MAX_MODELS) return out;
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    if (entry.isDirectory()) walk(join(dir, entry.name), depth + 1, out);
    else if (entry.name.endsWith(MANIFEST_SUFFIX) && out.length < MAX_MODELS) out.push(join(dir, entry.name));
  }
  return out;
}

export function findModels(root: string, folder: string): string[] {
  const start = inside(root, folder);
  if (!start || !existsSync(start)) return [];
  const found = statSync(start).isFile() ? [start] : walk(start, 0, []);
  return found.map((path) => relative(resolve(root), path)).sort();
}

export function readModel(root: string, path: string): Read {
  const at = inside(root, path);
  if (!at || !existsSync(at)) return { path, fault: `There is no file ${path}.` };
  try { return { path, dir: dirname(at), manifest: parseJson(readFileSync(at, 'utf8'), manifestShape) }; } catch (e) {
    if (!(e instanceof z.ZodError)) return { path, fault: `${path} is not JSON.` };
    return { path, fault: `${path} does not describe a model: ${e.issues.map((i) => `${i.path.join('.') || 'the file'}: ${i.message}`).join('; ')}.` };
  }
}

const KEYWORD = /^(CONSTANTS?|INIT|NEXT|SPECIFICATION|INVARIANTS?|PROPERTY|PROPERTIES|SYMMETRY|VIEW|CONSTRAINTS?|ACTION_CONSTRAINTS?|CHECK_DEADLOCK|ALIAS|POSTCONDITION)$/;
const RULES = /^(INVARIANTS?|PROPERTY|PROPERTIES)$/;
export function rulesIn(config: string): string[] {
  const words = config.replace(/\(\*[\s\S]*?\*\)/g, ' ').replace(/\\\*.*$/gm, '').split(/\s+/).filter(Boolean);
  const rules: string[] = [];
  let listing = false;
  for (const word of words) {
    if (KEYWORD.test(word)) listing = RULES.test(word);
    else if (listing && !rules.includes(word)) rules.push(word);
  }
  return rules;
}

export interface Dropped { rules: string[]; properties: boolean; deadlock: boolean }
const PROPERTIES = /^(PROPERTY|PROPERTIES)$/;
export function withoutRules(config: string, dropped: Dropped): string {
  const out: string[] = [];
  let listing: string | null = null;
  for (const raw of config.replace(/\(\*[\s\S]*?\*\)/g, ' ').split(/\r?\n/)) {
    const kept: string[] = [];
    for (const token of raw.replace(/\\\*.*$/, '').split(/\s+/).filter(Boolean)) {
      if (KEYWORD.test(token)) { listing = RULES.test(token) ? token : null; kept.push(token); continue; }
      const gone = listing !== null && (dropped.rules.includes(token) || (dropped.properties && PROPERTIES.test(listing)));
      if (!gone) kept.push(token);
    }
    if (kept.length) out.push(kept.join(' '));
  }
  const lines = out.filter((line, i) => !(RULES.test(line) && (i === out.length - 1 || KEYWORD.test((out[i + 1] ?? '').split(' ')[0] ?? ''))));
  return [...lines, ...(dropped.deadlock ? ['CHECK_DEADLOCK FALSE'] : [])].join('\n') + '\n';
}

const stampOf = (text: Buffer) => createHash('sha256').update(text).digest('hex').slice(0, STAMP_CHARS);
function stampAt(root: string, path: string): string | null {
  const at = inside(root, path);
  return at && existsSync(at) && statSync(at).isFile() ? stampOf(readFileSync(at)) : null;
}

export type Drift = { file: string; why: 'missing' | 'unconfirmed' | 'changed' };
export function driftOf(root: string, manifest: Manifest): Drift[] {
  return manifest.covers.flatMap((path): Drift[] => {
    const now = stampAt(root, path);
    if (!now) return [{ file: path, why: 'missing' }];
    const then = manifest.synced[path];
    if (!then) return [{ file: path, why: 'unconfirmed' }];
    return then === now ? [] : [{ file: path, why: 'changed' }];
  });
}

export function confirm(root: string, model: Model): Drift[] {
  const missing = driftOf(root, model.manifest).filter((d) => d.why === 'missing');
  if (missing.length) return missing;
  const synced = Object.fromEntries(model.manifest.covers.map((path) => [path, stampAt(root, path) ?? '']));
  const at = inside(root, model.path);
  if (!at) return [];
  const kept = parseJson(readFileSync(at, 'utf8'), jsonNode);
  writeFileSync(at, `${JSON.stringify({ ...kept, synced }, null, INDENT)}\n`);
  return [];
}
