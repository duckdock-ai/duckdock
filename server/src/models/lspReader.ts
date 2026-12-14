import { accessSync, constants, readFileSync, realpathSync } from 'node:fs';
import { delimiter, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { UNIT_KIND, type CodeUnit, type CodeUse, type UnitKind } from './codeGraph.shared.js';
import { startLsp, type Lsp } from './lsp.js';
import type { Isolation } from '../agents/adapters/types.js';

const MAX_FILES = 2000;
const MAX_ASKED = 5000;
const MAX_HEAD_CHARS = 160;
const AT_ONCE = 6;
const SETTLED = { status: 'status', progress: 'progress' } as const;
const SYMBOL = { module: 2, namespace: 3, class: 5, method: 6, constructor: 9, enum: 10, interface: 11, function: 12, variable: 13, constant: 14, object: 19, struct: 23 };
const TYPES = new Set([SYMBOL.class, SYMBOL.enum, SYMBOL.interface, SYMBOL.struct]);
const HOLDERS = new Set([SYMBOL.module, SYMBOL.namespace, SYMBOL.object]);
const MEMBERS = new Set([SYMBOL.method, SYMBOL.constructor]);
const VALUES = new Set([SYMBOL.variable, SYMBOL.constant]);

export interface LanguageServer { language: string; command: string; args: string[]; files: RegExp; languageId: (path: string) => string; settled: (typeof SETTLED)[keyof typeof SETTLED]; owner: (name: string) => string; entry: (name: string, path: string) => boolean }
const plain = (name: string) => name;
const MAIN = 'main';
const HEADER = /\.(h|hh|hpp)$/;
const startsProgram = (name: string) => name === MAIN;
const called = () => false;
const C_SOURCE = /\.[ch]$/;
export const LANGUAGE_SERVERS: LanguageServer[] = [
  { language: 'Rust', command: 'rust-analyzer', args: [], files: /\.rs$/, languageId: () => 'rust', settled: SETTLED.status, owner: (name) => name.replace(/^impl(<[^>]*>)?\s+/, '').replace(/^.+\sfor\s+/, ''), entry: startsProgram },
  { language: 'Go', command: 'gopls', args: [], files: /\.go$/, languageId: () => 'go', settled: SETTLED.progress, owner: plain, entry: startsProgram },
  { language: 'Python', command: 'pyright-langserver', args: ['--stdio'], files: /\.py$/, languageId: () => 'python', settled: SETTLED.progress, owner: plain, entry: called },
  { language: 'C and C++', command: 'clangd', args: [], files: /\.(c|h|cc|cpp|cxx|hh|hpp)$/, languageId: (path) => (C_SOURCE.test(path) ? 'c' : 'cpp'), settled: SETTLED.progress, owner: plain, entry: (name, path) => startsProgram(name) || HEADER.test(path) },
  { language: 'Swift', command: 'sourcekit-lsp', args: [], files: /\.swift$/, languageId: () => 'swift', settled: SETTLED.progress, owner: plain, entry: startsProgram },
  { language: 'Java', command: 'jdtls', args: [], files: /\.java$/, languageId: () => 'java', settled: SETTLED.progress, owner: plain, entry: (name) => name.endsWith('.main') },
  { language: 'Kotlin', command: 'kotlin-language-server', args: [], files: /\.kt$/, languageId: () => 'kotlin', settled: SETTLED.progress, owner: plain, entry: startsProgram },
  { language: 'C#', command: 'csharp-ls', args: [], files: /\.cs$/, languageId: () => 'csharp', settled: SETTLED.progress, owner: plain, entry: (name) => name.endsWith('.Main') },
  { language: 'Ruby', command: 'ruby-lsp', args: [], files: /\.rb$/, languageId: () => 'ruby', settled: SETTLED.progress, owner: plain, entry: called },
  { language: 'PHP', command: 'intelephense', args: ['--stdio'], files: /\.php$/, languageId: () => 'php', settled: SETTLED.progress, owner: plain, entry: called },
];

export function installed(command: string): boolean {
  return (process.env.PATH ?? '').split(delimiter).filter(Boolean).some((dir) => { try { accessSync(join(dir, command), constants.X_OK); return true; } catch { return false; } });
}

const position = z.object({ line: z.number(), character: z.number() });
const range = z.object({ start: position, end: position });
interface DocSymbol { name: string; kind: number; range: z.infer<typeof range>; selectionRange: z.infer<typeof range>; children?: DocSymbol[] | undefined }
const docSymbol: z.ZodType<DocSymbol> = z.lazy(() => z.object({ name: z.string(), kind: z.number(), range, selectionRange: range, children: z.array(docSymbol).optional() }));
const docSymbols = z.array(docSymbol).catch([]);
const locations = z.array(z.object({ uri: z.string(), range })).catch([]);
const quiet = z.object({ quiescent: z.boolean() });

interface Found { unit: CodeUnit; uri: string; at: z.infer<typeof position> }
function unitsFrom(symbols: DocSymbol[], path: string, uri: string, lines: string[], server: LanguageServer): Found[] {
  const found: Found[] = [];
  const add = (symbol: DocSymbol, name: string, kind: UnitKind) => {
    const head = (lines[symbol.selectionRange.start.line] ?? '').trim().slice(0, MAX_HEAD_CHARS);
    found.push({ unit: { id: `${path}#${name}`, file: path, name, kind, line: symbol.range.start.line + 1, end: symbol.range.end.line + 1, head, entry: server.entry(name, path) }, uri, at: symbol.selectionRange.start });
  };
  const walk = (list: DocSymbol[], owner: string) => {
    for (const symbol of list) {
      const name = owner ? `${owner}.${symbol.name}` : symbol.name;
      if (symbol.kind === SYMBOL.function) add(symbol, name, UNIT_KIND.function);
      else if (MEMBERS.has(symbol.kind)) add(symbol, name, UNIT_KIND.method);
      else if (TYPES.has(symbol.kind)) { add(symbol, name, UNIT_KIND.class); walk(symbol.children ?? [], name); }
      else if (HOLDERS.has(symbol.kind)) walk(symbol.children ?? [], server.owner(name));
      else if (VALUES.has(symbol.kind) && !owner) add(symbol, name, UNIT_KIND.value);
    }
  };
  walk(symbols, '');
  return found;
}

async function inTurns<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const run = async () => { for (let item = items[next++]; item !== undefined; item = items[next++]) await work(item); };
  await Promise.all(Array.from({ length: AT_ONCE }, run));
}

async function opened(lsp: Lsp, server: LanguageServer, root: string, paths: string[], texts: Map<string, string | null> | undefined): Promise<Found[]> {
  const found: Found[] = [];
  for (const path of paths.slice(0, MAX_FILES)) {
    const earlier = texts?.get(path);
    if (earlier === null) continue;
    let text = earlier ?? '';
    if (earlier === undefined) { try { text = readFileSync(join(root, path), 'utf8'); } catch { continue; } }
    const uri = pathToFileURL(join(root, path)).href;
    lsp.notify('textDocument/didOpen', { textDocument: { uri, languageId: server.languageId(path), version: 1, text } });
    const symbols = docSymbols.parse(await lsp.request('textDocument/documentSymbol', { textDocument: { uri } }).catch(() => []));
    found.push(...unitsFrom(symbols, path, uri, text.split('\n'), server));
  }
  return found;
}

function holder(units: CodeUnit[], line: number): CodeUnit | undefined {
  return units.filter((unit) => unit.line <= line && unit.end >= line).sort((a, b) => (a.end - a.line) - (b.end - b.line))[0];
}

export async function readWith(server: LanguageServer, root: string, paths: string[], texts: Map<string, string | null> | undefined, isolation: Isolation | null): Promise<{ units: CodeUnit[]; uses: CodeUse[] }> {
  const real = realpathSync(root);
  const lsp = startLsp(server.command, server.args, real, isolation);
  try {
    const rootUri = pathToFileURL(real).href;
    await lsp.request('initialize', {
      processId: process.pid, rootUri, workspaceFolders: [{ uri: rootUri, name: 'project' }],
      capabilities: { textDocument: { documentSymbol: { hierarchicalDocumentSymbolSupport: true }, references: {} }, window: { workDoneProgress: true }, experimental: { serverStatusNotification: true } },
    });
    lsp.notify('initialized', {});
    const found = await opened(lsp, server, real, paths, texts);
    if (server.settled === SETTLED.status) await lsp.until('experimental/serverStatus', (params) => { const status = quiet.safeParse(params); return status.success && status.data.quiescent; });
    await lsp.drained();
    const byFile = new Map<string, CodeUnit[]>();
    for (const { unit } of found) byFile.set(unit.file, [...(byFile.get(unit.file) ?? []), unit]);
    const uses = new Map<string, CodeUse>();
    await inTurns(found.slice(0, MAX_ASKED), async ({ unit, uri, at }) => {
      const places = locations.parse(await lsp.request('textDocument/references', { textDocument: { uri }, position: at, context: { includeDeclaration: false } }).catch(() => []));
      for (const place of places) {
        const path = relative(real, fileURLToPath(place.uri)).split(sep).join('/');
        const from = holder(byFile.get(path) ?? [], place.range.start.line + 1);
        if (from && from.id !== unit.id) uses.set(`${from.id}\n${unit.id}`, { from: from.id, to: unit.id });
      }
    });
    const units = new Map<string, CodeUnit>();
    for (const { unit } of found) if (!units.has(unit.id)) units.set(unit.id, unit);
    return { units: [...units.values()], uses: [...uses.values()] };
  } finally {
    await lsp.close();
  }
}
