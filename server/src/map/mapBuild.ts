import { filesUsing, mapFilesOf, mapNodesOf, mapStateOf, nodesIn, setMapState, writeMap, type MapEdgeRow, type MapFileRow, type MapNodeRow, type Project } from '../db.js';
import { gitEnv } from '../platform/shadow.js';
import { readJson } from '../platform/stored.js';
import { areaOf } from '../models/codeMap.shared.js';
import { unitKey, withTypeScript, type FileUnits, type TreeText } from '../models/codeGraph.js';
import { installed, LANGUAGE_SERVERS, readWith, type LanguageServer } from '../models/lspReader.js';
import type { CodeUse } from '../models/codeGraph.shared.js';
import { baseTree, blobTexts, type BaseTree } from './baseTree.js';
import { classifyUpdate, type UpdateDecision } from './changeClassifier.js';
import { analyzeChanges, contentFingerprint, extractFileFingerprint, filePrint, type FileFingerprint } from './fingerprint.js';
import { createIgnoreFilter } from './ignoreFilter.js';
import { STARTS_JOIN, callEdges, changeRows, fileNode, importEdges, symbolNodes, syntaxCallEdges, syntaxUnits, uniqueEdges, type FileSymbols, type RowSource } from './mapRows.js';
import { analyzeFileFull, hasSyntax, startSyntax, SYNTAX_GRAMMAR_VERSION, type FileAnalysis } from './syntax/treeSitter.js';
import { MAP_STATUS, PASS, TIER, UNREAD, type PassClass, type Tier, type Unread } from './mapShapes.shared.js';
import { z } from 'zod';

export const MAP_SCHEMA = 1;
const BUILD_TIMEOUT_MS = 300_000;
const MS_PER_SECOND = 1000;
const PROGRESS_EVERY_FILES = 50;
const PRELOADED = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|json)$/;
const SKIP_REASON = 'No changes detected';
const STAGE = { listing: 'listing', reading: 'reading', writing: 'writing' } as const;
const FULL_DECISION = (reason: string): UpdateDecision => ({ action: PASS.full, filesToReanalyze: [], rerunArchitecture: true, rerunTour: true, reason });

export class MapTimeout extends Error {}

interface Pass {
  project: Project;
  tree: BaseTree;
  text: TreeText;
  prior: Map<string, MapFileRow>;
  analyses: Map<string, FileAnalysis | null>;
  prints: Map<string, FileFingerprint>;
  symbols: Map<string, FileSymbols>;
  tiers: Map<string, Tier>;
  uses: CodeUse[];
  unread: Unread[];
  missing: string[];
  partial: boolean;
  deadline: number;
  done: number;
}

const printOf = (row: MapFileRow | undefined): FileFingerprint | null => (row?.print ? readJson(row.print, filePrint.nullable(), null) : null);

function tick(pass: Pass): void {
  pass.done += 1;
  if (Date.now() > pass.deadline) throw new MapTimeout(`the map took longer than ${BUILD_TIMEOUT_MS / MS_PER_SECOND} s`);
  if (pass.done % PROGRESS_EVERY_FILES === 0) setMapState(pass.project.id, { done: pass.done });
}

function textReader(root: string, tree: BaseTree, preloaded: Map<string, string>): TreeText {
  const text = (path: string): string | null => {
    const sha = tree.blobs.get(path);
    if (!sha) return null;
    const kept = preloaded.get(sha);
    if (kept !== undefined) return kept;
    const ran = Bun.spawnSync(['git', 'cat-file', 'blob', sha], { cwd: root, env: gitEnv(root) });
    return ran.exitCode === 0 ? ran.stdout.toString() : null;
  };
  return { paths: [...tree.blobs.keys()], text };
}

function analyze(pass: Pass, paths: Iterable<string>): void {
  for (const path of paths) {
    if (pass.analyses.has(path)) continue;
    const text = pass.text.text(path) ?? '';
    let analysis: FileAnalysis | null = null;
    if (hasSyntax(path)) {
      try { analysis = analyzeFileFull(path, text); } catch { pass.unread.push({ file: path, reason: UNREAD.syntax }); }
    }
    pass.analyses.set(path, analysis);
    pass.prints.set(path, analysis ? extractFileFingerprint(path, text, analysis.structure) : contentFingerprint(path, text));
  }
}

interface Decided { decision: UpdateDecision; structural: string[] }
function decide(pass: Pass, full: boolean, changed: string[], removed: string[]): Decided {
  if (full) return { decision: FULL_DECISION('a full build was asked'), structural: [] };
  if (!pass.prior.size) return { decision: FULL_DECISION('no earlier map'), structural: [] };
  const existing = new Map<string, FileFingerprint>();
  for (const [path, row] of pass.prior) { const print = printOf(row); if (print) existing.set(path, print); }
  const analysis = analyzeChanges({ changed: [...changed, ...removed], existing, current: (path) => pass.prints.get(path) ?? null });
  return { decision: classifyUpdate(analysis, pass.prior.size, [...pass.prior.keys()], pass.text.paths.slice()), structural: [...analysis.structurallyChangedFiles, ...analysis.deletedFiles] };
}

function knownOf(pass: Pass, skip: Set<string>, fresh: FileUnits[]): Map<string, string> {
  const known = new Map<string, string>();
  for (const node of mapNodesOf(pass.project.id)) {
    if (skip.has(node.file) || !node.starts) continue;
    for (const at of node.starts.split(STARTS_JOIN)) known.set(unitKey(pass.project.repo_path, node.file, Number(at)), node.id);
  }
  for (const file of fresh) for (const [id, at] of file.starts) known.set(unitKey(pass.project.repo_path, file.path, at), id);
  return known;
}

async function readCompiled(pass: Pass, decided: Decided, removed: string[]): Promise<void> {
  const { decision, structural } = decided;
  const everything = decision.action === PASS.full;
  const asked = new Set(decision.filesToReanalyze);
  const read = await withTypeScript(pass.project.repo_path, pass.text, async (session) => {
    const listed = new Set(session.listed);
    const first = everything ? session.listed : session.listed.filter((path) => asked.has(path));
    const chosen = new Set(first);
    const dependents = everything ? [] : filesUsing(pass.project.id, structural).filter((path) => listed.has(path) && !chosen.has(path));
    const reread = [...first, ...dependents];
    const files = await session.units(reread);
    setMapState(pass.project.id, { stage: STAGE.reading, done: 0, of: reread.length });
    const uses = await session.uses(reread, knownOf(pass, new Set([...reread, ...removed]), files), () => tick(pass));
    return { files, uses, listed, capped: session.capped };
  });
  if (!read) return;
  for (const path of read.listed) pass.tiers.set(path, TIER.compiler);
  for (const file of read.files) pass.symbols.set(file.path, { path: file.path, units: file.units, starts: file.starts });
  pass.uses.push(...read.uses);
  pass.partial ||= read.capped;
}

async function readLanguage(pass: Pass, server: LanguageServer, paths: string[]): Promise<void> {
  const texts = new Map(paths.map((path) => [path, pass.text.text(path)]));
  const part = await readWith(server, pass.project.repo_path, paths, texts, null).catch(() => null);
  if (!part) { pass.partial = true; pass.unread.push(...paths.map((file) => ({ file, reason: UNREAD.failed }))); return; }
  for (const path of paths) { pass.tiers.set(path, TIER.lsp); pass.symbols.set(path, { path, units: part.units.filter((unit) => unit.file === path), starts: [] }); }
  pass.uses.push(...part.uses);
}

async function readLanguages(pass: Pass, decision: UpdateDecision, touched: Set<string>): Promise<void> {
  for (const server of LANGUAGE_SERVERS) {
    const paths = pass.text.paths.filter((path) => server.files.test(path));
    if (!paths.length) continue;
    if (!installed(server.command)) { pass.missing.push(`${server.language} (${server.command})`); continue; }
    for (const path of paths) pass.tiers.set(path, TIER.lsp);
    if (decision.action === PASS.full || [...touched].some((path) => server.files.test(path))) await readLanguage(pass, server, paths);
  }
}

function filesToWrite(pass: Pass, decision: UpdateDecision, changed: string[]): string[] {
  if (decision.action === PASS.full) return pass.text.paths.slice();
  return [...new Set([...changed, ...pass.symbols.keys()])].filter((path) => pass.tree.blobs.has(path));
}

function rowsOf(pass: Pass, paths: string[]): { nodes: MapNodeRow[]; edges: MapEdgeRow[]; files: MapFileRow[] } {
  const source: RowSource = { projectId: pass.project.id, text: pass.text.text, exists: (path) => pass.tree.blobs.has(path) };
  const nodes: MapNodeRow[] = [];
  const edges: MapEdgeRow[] = [];
  const files: MapFileRow[] = [];
  for (const path of paths) {
    const analysis = pass.analyses.get(path) ?? null;
    const symbols = pass.symbols.get(path) ?? (analysis ? { path, units: syntaxUnits(path, analysis.structure, (pass.text.text(path) ?? '').split('\n')), starts: [] } : null);
    const tier = pass.tiers.get(path) ?? (analysis ? TIER.syntax : TIER.none);
    nodes.push(fileNode(source, path));
    if (symbols) nodes.push(...symbolNodes(source, symbols));
    if (analysis) edges.push(...importEdges(source, path, analysis.structure));
    if (analysis && symbols && tier === TIER.syntax) edges.push(...syntaxCallEdges(pass.project.id, path, analysis, symbols.units));
    const print = pass.prints.get(path) ?? printOf(pass.prior.get(path));
    files.push({ project_id: pass.project.id, path, blob: pass.tree.blobs.get(path) ?? '', print: print ? JSON.stringify(print) : '', lang: analysis?.language ?? '', tier, area: areaOf(path).id });
  }
  edges.push(...callEdges(pass.project.id, nodes, pass.uses));
  return { nodes, edges: uniqueEdges(edges), files };
}

async function startPass(project: Project): Promise<{ pass: Pass; changed: string[]; removed: string[]; schemaChanged: boolean }> {
  const ignored = createIgnoreFilter();
  const listed = await baseTree(project.repo_path, project.base_branch);
  const tree: BaseTree = { commit: listed.commit, blobs: new Map([...listed.blobs].filter(([path]) => !ignored.isIgnored(path))) };
  const prior = new Map(mapFilesOf(project.id).map((row) => [row.path, row]));
  const state = mapStateOf(project.id);
  const changed = [...tree.blobs].filter(([path, blob]) => prior.get(path)?.blob !== blob).map(([path]) => path);
  const removed = [...prior.keys()].filter((path) => !tree.blobs.has(path));
  const pass: Pass = { project, tree, text: textReader(project.repo_path, tree, new Map()), prior, analyses: new Map(), prints: new Map(), symbols: new Map(), tiers: new Map(), uses: [], unread: [], missing: [], partial: false, deadline: Date.now() + BUILD_TIMEOUT_MS, done: 0 };
  return { pass, changed, removed, schemaChanged: Boolean(state?.built_at) && (state?.schema_version !== MAP_SCHEMA || state.grammar !== SYNTAX_GRAMMAR_VERSION) };
}

export async function buildMap(project: Project, full: boolean): Promise<PassClass> {
  const started = Date.now();
  setMapState(project.id, { stage: STAGE.listing, done: 0, of: 0, ...(mapStateOf(project.id)?.built_at ? {} : { status: MAP_STATUS.building }) });
  const { pass, changed, removed, schemaChanged } = await startPass(project);
  if (!full && !schemaChanged && pass.prior.size && !changed.length && !removed.length) {
    setMapState(project.id, { head: pass.tree.commit, pass: PASS.skip, reason: SKIP_REASON, stage: '', took_ms: Date.now() - started, last_error: '' });
    return PASS.skip;
  }
  const needed = [...pass.tree.blobs].filter(([path]) => PRELOADED.test(path) || LANGUAGE_SERVERS.some((server) => server.files.test(path))).map(([, sha]) => sha);
  pass.text = textReader(project.repo_path, pass.tree, await blobTexts(project.repo_path, needed));
  await startSyntax();
  analyze(pass, changed);
  const decided = decide(pass, full || schemaChanged, changed, removed);
  const { decision } = decided;
  if (decision.action === PASS.full) analyze(pass, pass.text.paths);
  await readCompiled(pass, decided, removed);
  analyze(pass, pass.symbols.keys());
  await readLanguages(pass, decision, new Set([...changed, ...removed]));
  setMapState(project.id, { stage: STAGE.writing });
  const paths = filesToWrite(pass, decision, changed);
  const { nodes, edges, files } = rowsOf(pass, paths);
  const before = pass.prior.size ? nodesIn(project.id, [...changed, ...removed]) : [];
  const changedNow = new Set([...changed, ...removed]);
  writeMap(project.id, {
    files, dropped: removed, reread: paths, nodes, edges,
    changes: pass.prior.size ? changeRows({ projectId: project.id, head: pass.tree.commit }, before, nodes.filter((node) => changedNow.has(node.file))) : [],
    state: {
      head: pass.tree.commit, built_at: Date.now(), status: pass.partial ? MAP_STATUS.partial : MAP_STATUS.ready, pass: decision.action, reason: decision.reason, stage: '', done: 0, of: 0,
      took_ms: Date.now() - started, last_error: '', files: pass.tree.blobs.size, unread: JSON.stringify(pass.unread), missing: JSON.stringify(pass.missing), schema_version: MAP_SCHEMA, grammar: SYNTAX_GRAMMAR_VERSION,
    },
  });
  return decision.action;
}

const unreadShape = z.array(z.object({ file: z.string(), reason: z.enum(UNREAD) }));
export const unreadOf = (raw: string): Unread[] => readJson(raw, unreadShape, []);
export const missingOf = (raw: string): string[] => readJson(raw, z.array(z.string()), []);
