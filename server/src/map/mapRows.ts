import { createHash } from 'node:crypto';
import type { MapChangeRow, MapEdgeRow, MapNodeRow } from '../db.js';
import { areaOf } from '../models/codeMap.shared.js';
import { CHANGE, UNIT_KIND, type CodeUnit, type CodeUse } from '../models/codeGraph.shared.js';
import type { FileAnalysis } from './syntax/treeSitter.js';
import { resolveImport } from './importResolver.js';
import { tokenize } from './searchTokenizer.js';
import { CONF, FILE_ID_PREFIX, MAP_NODE, type Confidence } from './mapShapes.shared.js';
import type { EdgeType, StructuralAnalysis } from './mapTypes.shared.js';

const MAX_HEAD_CHARS = 160;
const PATH_JOIN = '/';
export const STARTS_JOIN = ',';

const MAX_WORDS = 120;
const SHORTEST_WORD = 3;
const NUMBER = /^\d+$/;
const bodyOf = (body: string) => ({ hash: hashOf(body), words: [...new Set(tokenize(body).filter((word) => word.length >= SHORTEST_WORD && !NUMBER.test(word) && !word.includes('/')))].slice(0, MAX_WORDS).join(' ') });

export const fileIdOf = (path: string) => `${FILE_ID_PREFIX}${path}`;
const hashOf = (text: string) => createHash('sha256').update(text).digest('hex');

export interface FileSymbols { path: string; units: CodeUnit[]; starts: [string, number][] }
export interface RowSource { projectId: string; text: (path: string) => string | null; exists: (path: string) => boolean }

export function fileNode(source: RowSource, path: string): MapNodeRow {
  const text = source.text(path);
  const lines = text === null ? 0 : text.split('\n').length;
  return { project_id: source.projectId, id: fileIdOf(path), kind: MAP_NODE.file, sub: '', name: path.split(PATH_JOIN).pop() ?? path, file: path, line: 1, end: lines, head: '', entry: false, area: areaOf(path).id, starts: '', hash: '', words: '' };
}

export function syntaxUnits(path: string, structure: StructuralAnalysis, lines: string[]): CodeUnit[] {
  const head = (line: number) => (lines[line - 1] ?? '').trim().slice(0, MAX_HEAD_CHARS);
  const classes = structure.classes.map((cls) => ({ id: `${path}#${cls.name}`, file: path, name: cls.name, kind: UNIT_KIND.class, line: cls.lineRange[0], end: cls.lineRange[1], head: head(cls.lineRange[0]), entry: false }));
  const functions = structure.functions.map((fn) => {
    const name = fn.owner ? `${fn.owner}.${fn.name}` : fn.name;
    return { id: `${path}#${name}`, file: path, name, kind: fn.owner || fn.kind ? UNIT_KIND.method : UNIT_KIND.function, line: fn.lineRange[0], end: fn.lineRange[1], head: head(fn.lineRange[0]), entry: false };
  });
  return [...classes, ...functions];
}

export function symbolNodes(source: RowSource, file: FileSymbols): MapNodeRow[] {
  const lines = (source.text(file.path) ?? '').split('\n');
  const rows = new Map<string, MapNodeRow>();
  const starts = new Map<string, number[]>();
  for (const [id, at] of file.starts) starts.set(id, [...(starts.get(id) ?? []), at]);
  for (const unit of file.units) {
    if (rows.has(unit.id)) continue;
    rows.set(unit.id, { project_id: source.projectId, id: unit.id, kind: MAP_NODE.symbol, sub: unit.kind, name: unit.name, file: unit.file, line: unit.line, end: unit.end, head: unit.head, entry: unit.entry, area: areaOf(unit.file).id, starts: (starts.get(unit.id) ?? []).join(STARTS_JOIN), ...bodyOf(lines.slice(unit.line - 1, unit.end).join('\n')) });
  }
  return [...rows.values()];
}

interface EdgeAt { projectId: string; file: string; conf: Confidence }
const edge = (at: EdgeAt, from: string, to: string, kind: EdgeType): MapEdgeRow => ({ project_id: at.projectId, from_id: from, to_id: to, kind, conf: at.conf, count: 1, file: at.file });

export function callEdges(projectId: string, nodes: MapNodeRow[], uses: CodeUse[]): MapEdgeRow[] {
  const fileOf = new Map(nodes.map((node) => [node.id, node.file]));
  return uses.flatMap((use) => { const file = fileOf.get(use.from); return file === undefined || use.from === use.to ? [] : [edge({ projectId, file, conf: CONF.extracted }, use.from, use.to, 'calls')]; });
}

export function syntaxCallEdges(projectId: string, path: string, analysis: FileAnalysis, units: CodeUnit[]): MapEdgeRow[] {
  const byName = new Map(units.map((unit) => [unit.name, unit.id]));
  return analysis.callGraph.flatMap((call) => {
    const from = byName.get(call.caller);
    const to = byName.get(call.callee);
    return from && to && from !== to ? [edge({ projectId, file: path, conf: CONF.inferred }, from, to, 'calls')] : [];
  });
}

export function importEdges(source: RowSource, path: string, structure: StructuralAnalysis): MapEdgeRow[] {
  return structure.imports.flatMap((imported) => {
    const target = resolveImport(path, imported.source, source.exists);
    return target && target !== path ? [edge({ projectId: source.projectId, file: path, conf: CONF.extracted }, fileIdOf(path), fileIdOf(target), 'imports')] : [];
  });
}

export function uniqueEdges(edges: MapEdgeRow[]): MapEdgeRow[] {
  const kept = new Map<string, MapEdgeRow>();
  for (const one of edges) {
    const key = `${one.from_id}\n${one.to_id}\n${one.kind}`;
    const seen = kept.get(key);
    if (seen) seen.count += 1; else kept.set(key, { ...one });
  }
  return [...kept.values()];
}

export function changeRows(at: { projectId: string; head: string }, before: MapNodeRow[], after: MapNodeRow[]): MapChangeRow[] {
  const old = new Map(before.filter((node) => node.kind === MAP_NODE.symbol).map((node) => [node.id, node]));
  const now = new Map(after.filter((node) => node.kind === MAP_NODE.symbol).map((node) => [node.id, node]));
  const time = Date.now();
  const row = (node: MapNodeRow, change: MapChangeRow['change']): MapChangeRow => ({ project_id: at.projectId, head: at.head, file: node.file, node_id: node.id, change, area: node.area, at: time });
  const rows: MapChangeRow[] = [];
  for (const [id, node] of now) {
    const was = old.get(id);
    if (!was) rows.push(row(node, CHANGE.added));
    else if (was.hash !== node.hash) rows.push(row(node, CHANGE.changed));
  }
  for (const [id, node] of old) if (!now.has(id)) rows.push(row(node, CHANGE.removed));
  return rows;
}
