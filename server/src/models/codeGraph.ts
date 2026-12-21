import type { Isolation } from '../agents/adapters/types.js';
import type { Project as StoredProject } from '../db.js';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Node, SourceFile } from 'typescript/unstable/ast';
import { isArrowFunction, isCallExpression, isClassDeclaration, isEmptyStatement, isEnumDeclaration, isExportDeclaration, isFunctionDeclaration, isFunctionExpression, isIdentifier, isImportDeclaration, isImportEqualsDeclaration, isInterfaceDeclaration, isMethodDeclaration, isModuleDeclaration, isShorthandPropertyAssignment, isTypeAliasDeclaration, isVariableStatement } from 'typescript/unstable/ast/is';
import { API, SymbolFlags, type Project, type Symbol as CodeSymbol } from 'typescript/unstable/async';
import type { FileSystem, FileSystemEntries } from 'typescript/unstable/fs';
import { git } from '../platform/git.js';
import { cache } from '../platform/cache.js';
import { installed, LANGUAGE_SERVERS, readWith } from './lspReader.js';
import { UNIT_KIND, type CodeGraph, type CodeUnit, type CodeUse, type UnitKind } from './codeGraph.shared.js';

const CONFIG = /(^|\/)tsconfig\.json$/;
const OUTSIDE = /(^|\/)node_modules\//;
const DECLARATION = /\.d\.[cm]?ts$/;
const MAX_FILES = 4000;
const MAX_HEAD_CHARS = 160;

interface Found { unit: CodeUnit; node: Node; name: Node | null }
interface Read { project: Project; file: SourceFile; path: string; found: Found[] }

const keyOf = (path: string, start: number) => `${path.toLowerCase()}:${start}`;
export const unitKey = (root: string, path: string, start: number) => keyOf(join(root, path), start);
const kindOf = (made: Node): UnitKind => (isArrowFunction(made) || isFunctionExpression(made) ? UNIT_KIND.function : isCallExpression(made) ? UNIT_KIND.built : UNIT_KIND.value);

function lineReader(text: string): (at: number) => number {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return (at) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) { const middle = Math.ceil((low + high) / 2); if ((starts[middle] ?? 0) <= at) low = middle; else high = middle - 1; }
    return low + 1;
  };
}

const declares = (node: Node) => isImportDeclaration(node) || isImportEqualsDeclaration(node) || isExportDeclaration(node) || isInterfaceDeclaration(node) || isTypeAliasDeclaration(node) || isEnumDeclaration(node) || isModuleDeclaration(node) || isEmptyStatement(node);

function unitsOf(file: SourceFile, path: string): Found[] {
  const lineOf = lineReader(file.text);
  const found: Found[] = [];
  const add = (name: string, kind: UnitKind, node: Node, named: Node | null, entry = false) => {
    const start = node.getStart(file);
    const head = (file.text.slice(start, start + MAX_HEAD_CHARS).split('\n')[0] ?? '').trim();
    found.push({ unit: { id: `${path}#${name}`, file: path, name, kind, line: lineOf(start), end: lineOf(node.getEnd()), head, entry }, node, name: named });
  };
  for (const statement of file.statements) {
    if (isFunctionDeclaration(statement) && statement.name) add(statement.name.text, UNIT_KIND.function, statement, statement.name);
    else if (isVariableStatement(statement)) {
      const before = found.length;
      for (const declared of statement.declarationList.declarations) {
        if (isIdentifier(declared.name) && declared.initializer) add(declared.name.text, kindOf(declared.initializer), declared, declared.name);
      }
      if (found.length === before) add('', UNIT_KIND.top, statement, null);
    } else if (isClassDeclaration(statement) && statement.name) {
      const owner = statement.name.text;
      add(owner, UNIT_KIND.class, statement, statement.name);
      const reachedThroughBase = (statement.heritageClauses?.length ?? 0) > 0;
      for (const member of statement.members) if (isMethodDeclaration(member) && isIdentifier(member.name)) add(`${owner}.${member.name.text}`, UNIT_KIND.method, member, member.name, reachedThroughBase);
    } else if (!declares(statement)) add('', UNIT_KIND.top, statement, null);
  }
  return found;
}

function namesIn(found: Found, own: Set<Node>): Node[] {
  const names: Node[] = [];
  const walk = (node: Node): void => {
    if (node !== found.node && own.has(node)) return;
    if (isIdentifier(node) && node !== found.name) names.push(node);
    node.forEachChild(walk);
  };
  walk(found.node);
  return names;
}

async function targetOf(symbol: CodeSymbol, read: Read, known: Map<string, string>): Promise<string | null> {
  const real = symbol.flags & SymbolFlags.Alias ? await read.project.checker.getAliasedSymbol(symbol) : symbol;
  const declared = real.valueDeclaration;
  if (!declared) return null;
  const node = await declared.resolve(read.project);
  return node ? known.get(keyOf(declared.path, node.getStart())) ?? null : null;
}

async function usesOf(read: Read, known: Map<string, string>): Promise<CodeUse[]> {
  const own = new Set(read.found.map((f) => f.node));
  const asked: { from: string; node: Node }[] = [];
  for (const found of read.found) for (const node of namesIn(found, own)) asked.push({ from: found.unit.id, node });
  if (!asked.length) return [];
  const symbols = [...await read.project.checker.getSymbolAtLocation(asked.map((a) => a.node))];
  for (const [i, { node }] of asked.entries()) if (isShorthandPropertyAssignment(node.parent)) symbols[i] = await read.project.checker.getShorthandAssignmentValueSymbol(node.parent);
  const targets = new Map<number, string | null>();
  const seen = new Set<string>();
  const uses: CodeUse[] = [];
  for (const [i, symbol] of symbols.entries()) {
    const from = asked[i]?.from;
    if (!symbol || from === undefined) continue;
    if (!targets.has(symbol.id)) targets.set(symbol.id, await targetOf(symbol, read, known));
    const to = targets.get(symbol.id);
    if (!to || to === from || seen.has(`${from}\n${to}`)) continue;
    seen.add(`${from}\n${to}`);
    uses.push({ from, to });
  }
  return uses;
}

const readable = (path: string) => !(path.startsWith('..') || OUTSIDE.test(path) || DECLARATION.test(path));

async function readAll(root: string, projects: readonly Project[]): Promise<Read[]> {
  const reads: Read[] = [];
  for (const [path, { project, name }] of (await ownersOf(root, projects)).owners) {
    const file = await project.program.getSourceFile(name);
    if (file) reads.push({ project, file, path, found: unitsOf(file, path) });
  }
  return reads;
}

const configsOf = (root: string, paths: readonly string[]) => paths.filter((path) => CONFIG.test(path) && !OUTSIDE.test(path)).map((path) => join(root, path));

const MAX_KEPT = 12;
const kept = cache<CodeGraph>({ name: 'models.code-graphs', maxEntries: MAX_KEPT });

type Texts = Map<string, string | null>;
function earlier(root: string, texts: Texts) {
  const at = new Map<string, string | null>();
  for (const [path, text] of texts) for (const base of [root, realpathSync(root)]) at.set(join(base, path).toLowerCase(), text);
  return {
    readFile: (name: string) => at.get(name.toLowerCase()),
    fileExists: (name: string) => { const text = at.get(name.toLowerCase()); return text === undefined ? undefined : text !== null; },
  };
}

export type ServerPlace = Isolation | null | undefined;
type Confine = (project: StoredProject, folder: string, task: { id: string; branch: string | null }) => Isolation | null;
let confine: Confine | null = null;
export const confineLanguageServers = (fn: Confine) => { confine = fn; };
export const serverPlaceOf = (project: StoredProject, folder: string, task: { id: string; branch: string | null }): ServerPlace => confine?.(project, folder, task);

export async function codeGraphAt(root: string, changes: string, before: Texts | undefined, isolation: ServerPlace): Promise<CodeGraph> {
  const head = await git(root, 'rev-parse', 'HEAD').catch(() => '');
  const stamp = createHash('sha256').update(head).update(changes).digest('hex');
  return kept.load(`${root}\n${before ? 'before' : 'now'}\n${stamp}`, () => codeGraph(root, before, isolation));
}

interface Part { units: CodeUnit[]; uses: CodeUse[] }
async function readTypeScript(root: string, listed: string[], before: Texts | undefined): Promise<Part | null> {
  const configs = configsOf(root, listed);
  if (!configs.length) return null;
  const api = new API({ cwd: root, ...(before ? { fs: earlier(root, before) } : {}) });
  try {
    const snapshot = await api.updateSnapshot({ openProjects: configs });
    const reads = await readAll(root, snapshot.getProjects());
    const known = new Map<string, string>();
    const units = new Map<string, CodeUnit>();
    for (const read of reads) {
      for (const found of read.found) {
        known.set(keyOf(join(root, read.path), found.node.getStart(read.file)), found.unit.id);
        if (!units.has(found.unit.id)) units.set(found.unit.id, found.unit);
      }
    }
    const uses: CodeUse[] = [];
    for (const read of reads) uses.push(...await usesOf(read, known));
    return { units: [...units.values()], uses };
  } finally {
    await api.close();
  }
}

export async function codeGraph(root: string, before: Texts | undefined, isolation: ServerPlace): Promise<CodeGraph> {
  const tracked = (await git(root, 'ls-files').catch(() => '')).split('\n').filter(Boolean);
  const listed = [...new Set([...tracked, ...[...(before ?? [])].filter(([, text]) => text !== null).map(([path]) => path)])].filter((path) => !OUTSIDE.test(path));
  const parts: Part[] = [];
  const missing: string[] = [];
  const own = await readTypeScript(root, listed, before);
  if (own) parts.push(own);
  for (const server of LANGUAGE_SERVERS) {
    const paths = listed.filter((path) => server.files.test(path));
    if (!paths.length) continue;
    const part = isolation !== undefined && installed(server.command) ? await readWith(server, root, paths, before, isolation).catch(() => null) : null;
    if (part) parts.push(part); else missing.push(`${server.language} (${server.command})`);
  }
  return { units: parts.flatMap((part) => part.units), uses: parts.flatMap((part) => part.uses), analysed: parts.length > 0, missing };
}

export interface TreeText { paths: readonly string[]; text: (path: string) => string | null }
export interface FileUnits { path: string; units: CodeUnit[]; starts: [string, number][] }
export interface TypeScriptSession {
  listed: string[];
  capped: boolean;
  units: (paths: string[]) => Promise<FileUnits[]>;
  uses: (paths: string[], known: Map<string, string>, each: () => void) => Promise<CodeUse[]>;
}

const slashed = (name: string) => name.split(sep).join('/');
function insideOf(root: string): (name: string) => string | null {
  const bases = [...new Set([root, realpathSync(root)].map(slashed))];
  return (raw) => {
    const name = slashed(raw);
    for (const base of bases) {
      if (name === base) return '';
      if (!name.startsWith(`${base}/`)) continue;
      const path = name.slice(base.length + 1);
      return OUTSIDE.test(`${path}/`) ? null : path;
    }
    return null;
  };
}

function foldersOf(paths: readonly string[]): Map<string, FileSystemEntries> {
  const folders = new Map<string, FileSystemEntries>([['', { files: [], directories: [] }]]);
  const folder = (path: string): FileSystemEntries => {
    const found = folders.get(path) ?? { files: [], directories: [] };
    folders.set(path, found);
    return found;
  };
  for (const path of paths) {
    const parts = path.split('/');
    parts.forEach((name, i) => {
      const parent = parts.slice(0, i).join('/');
      if (i === parts.length - 1) { folder(parent).files.push(name); return; }
      const own = parts.slice(0, i + 1).join('/');
      if (!folders.has(own)) { folder(parent).directories.push(name); folder(own); }
    });
  }
  return folders;
}

function treeFs(root: string, tree: TreeText): FileSystem {
  const inside = insideOf(root);
  const files = new Set(tree.paths);
  const folders = foldersOf(tree.paths);
  const answer = <T>(name: string, inTree: (path: string) => T): T | undefined => { const path = inside(name); return path === null ? undefined : inTree(path); };
  return {
    readFile: (name) => answer(name, (path) => (files.has(path) ? tree.text(path) : null)),
    fileExists: (name) => answer(name, (path) => files.has(path)),
    directoryExists: (name) => answer(name, (path) => folders.has(path)),
    getAccessibleEntries: (name) => answer(name, (path) => folders.get(path) ?? { files: [], directories: [] }),
    realpath: (name) => answer(name, () => name),
  };
}

interface Owner { project: Project; name: string }
async function ownersOf(root: string, projects: readonly Project[]): Promise<{ owners: Map<string, Owner>; capped: boolean }> {
  const owners = new Map<string, Owner>();
  let capped = false;
  for (const project of projects) {
    for (const name of await project.program.getSourceFileNames()) {
      const path = relative(root, name).split(sep).join('/');
      if (!readable(path) || owners.has(path)) continue;
      if (owners.size >= MAX_FILES) capped = true;
      else owners.set(path, { project, name });
    }
  }
  return { owners, capped };
}

export async function withTypeScript<T>(root: string, tree: TreeText, work: (session: TypeScriptSession) => Promise<T>): Promise<T | null> {
  const configs = configsOf(root, tree.paths);
  if (!configs.length) return null;
  const api = new API({ cwd: root, fs: treeFs(root, tree) });
  try {
    const snapshot = await api.updateSnapshot({ openProjects: configs });
    const { owners, capped } = await ownersOf(root, snapshot.getProjects());
    const reads = new Map<string, Read>();
    const readOf = async (path: string): Promise<Read | null> => {
      const kept = reads.get(path);
      const owner = owners.get(path);
      if (kept || !owner) return kept ?? null;
      const file = await owner.project.program.getSourceFile(owner.name);
      if (!file) return null;
      const read = { project: owner.project, file, path, found: unitsOf(file, path) };
      reads.set(path, read);
      return read;
    };
    const units = async (paths: string[]): Promise<FileUnits[]> => {
      const found: FileUnits[] = [];
      for (const path of paths) {
        const read = await readOf(path);
        if (read) found.push({ path, units: read.found.map((f) => f.unit), starts: read.found.map((f) => [f.unit.id, f.node.getStart(read.file)]) });
      }
      return found;
    };
    const uses = async (paths: string[], known: Map<string, string>, each: () => void): Promise<CodeUse[]> => {
      const found: CodeUse[] = [];
      for (const path of paths) {
        const read = await readOf(path);
        if (read) found.push(...await usesOf(read, known));
        each();
      }
      return found;
    };
    return await work({ listed: [...owners.keys()], capped, units, uses });
  } finally {
    await api.close();
  }
}
