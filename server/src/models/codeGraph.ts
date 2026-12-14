import type { Isolation } from '../agents/adapters/types.js';
import type { Project as StoredProject } from '../db.js';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Node, SourceFile } from 'typescript/unstable/ast';
import { isArrowFunction, isCallExpression, isClassDeclaration, isEmptyStatement, isEnumDeclaration, isExportDeclaration, isFunctionDeclaration, isFunctionExpression, isIdentifier, isImportDeclaration, isImportEqualsDeclaration, isInterfaceDeclaration, isMethodDeclaration, isModuleDeclaration, isShorthandPropertyAssignment, isTypeAliasDeclaration, isVariableStatement } from 'typescript/unstable/ast/is';
import { API, SymbolFlags, type Project, type Symbol as CodeSymbol } from 'typescript/unstable/async';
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

async function readAll(root: string, projects: readonly Project[]): Promise<Read[]> {
  const reads: Read[] = [];
  const taken = new Set<string>();
  for (const project of projects) {
    for (const name of await project.program.getSourceFileNames()) {
      const path = relative(root, name).split(sep).join('/');
      if (path.startsWith('..') || OUTSIDE.test(path) || DECLARATION.test(path) || taken.has(path) || taken.size >= MAX_FILES) continue;
      const file = await project.program.getSourceFile(name);
      if (!file) continue;
      taken.add(path);
      reads.push({ project, file, path, found: unitsOf(file, path) });
    }
  }
  return reads;
}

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
  const configs = listed.filter((path) => CONFIG.test(path) && !OUTSIDE.test(path)).map((path) => join(root, path));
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
