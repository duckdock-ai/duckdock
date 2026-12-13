import { isTest, type Proofs } from './coverage.js';
import { CHANGE, PLANNED, PROOF, UNIT_KIND, type Change, type ChangeMap, type ChangedUnit, type CodeGraph, type CodeUnit, type Planned, type Proof } from './codeGraph.shared.js';
import { type PlanItem } from '../shapes/plan.shared.js';

const MAX_CHANGED = 80;
const MAX_NEAR = 80;
const MAX_UNREAD = 30;
const MAX_PATCH_LINES = 240;
const FILE = /^\+\+\+ (?:b\/)?(.+)$/;
const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)/;
const GONE = '/dev/null';

interface Touched { added: Set<number>; touched: Set<number>; shown: { line: number; text: string }[] }
export function touchedLines(diff: string): Map<string, Touched> {
  const files = new Map<string, Touched>();
  let current: Touched | null = null;
  let line = 0;
  for (const text of diff.split('\n')) {
    const file = FILE.exec(text);
    if (file) { current = file[1] === GONE ? null : { added: new Set(), touched: new Set(), shown: [] }; if (current && file[1]) files.set(file[1], current); continue; }
    const hunk = HUNK.exec(text);
    if (hunk) { line = Number(hunk[1]); continue; }
    if (!current || text.startsWith('---')) continue;
    const marked = text.startsWith('+') || text.startsWith('-') || text.startsWith(' ');
    if (marked) current.shown.push({ line, text });
    if (text.startsWith('+')) current.added.add(line);
    else if (text.startsWith('-')) current.touched.add(line);
    if (marked && !text.startsWith('-')) line += 1;
  }
  return files;
}

function changeOf(unit: CodeUnit, lines: Touched | undefined): Change {
  if (!lines) return CHANGE.same;
  let added = 0;
  let touched = false;
  for (let line = unit.line; line <= unit.end; line++) { if (lines.added.has(line)) added += 1; else if (lines.touched.has(line)) touched = true; }
  if (added === unit.end - unit.line + 1) return CHANGE.added;
  return added > 0 || touched ? CHANGE.changed : CHANGE.same;
}

const patchOf = (unit: CodeUnit, lines: Touched | undefined): string[] => (lines?.shown ?? []).filter((shown) => shown.line >= unit.line && shown.line <= unit.end).slice(0, MAX_PATCH_LINES).map((shown) => shown.text);

const idOf = (item: PlanItem) => `${item.file}#${item.name}`;
const ghost = (item: PlanItem): ChangedUnit => ({ id: idOf(item), file: item.file, name: item.name, kind: UNIT_KIND.function, line: 0, end: 0, head: '', entry: false, change: CHANGE.same, patch: [], planned: PLANNED.waiting, why: item.why, proof: null });

function plannedOf(unit: ChangedUnit, item: PlanItem | undefined, planning: boolean): Planned {
  if (!planning) return PLANNED.none;
  if (unit.change === CHANGE.same) return item ? PLANNED.waiting : PLANNED.none;
  return item ? PLANNED.done : PLANNED.extra;
}

const PATH = /^(?:---|\+\+\+) [ab]\/(.+)$/;
const REMOVES = /^-(?!--)/m;
export const removesLines = (diff: string): boolean => REMOVES.test(diff);
export const pathsOf = (diff: string): string[] => [...new Set(diff.split('\n').flatMap((line) => { const path = PATH.exec(line)?.[1]; return path ? [path] : []; }))];

export interface Before { graph: CodeGraph; texts: Map<string, string | null> }
function removedOf(before: Before, has: (id: string) => boolean): ChangedUnit[] {
  return before.graph.units.filter((unit) => !has(unit.id) && before.texts.has(unit.file)).map((unit) => ({
    ...unit, change: CHANGE.removed, planned: PLANNED.none, why: '', proof: null,
    patch: (before.texts.get(unit.file) ?? '').split('\n').slice(unit.line - 1, unit.end).slice(0, MAX_PATCH_LINES).map((line) => `-${line}`),
  }));
}

const PROVABLE = new Set<string>([UNIT_KIND.function, UNIT_KIND.method, UNIT_KIND.class]);
function proofOf(unit: CodeUnit, change: Change, proofs: Proofs): Proof | null {
  if (change === CHANGE.same || !PROVABLE.has(unit.kind) || isTest(unit.file)) return null;
  const tested = proofs.tested.has(unit.id);
  const modelled = proofs.modelled.has(unit.file);
  if (tested && modelled) return PROOF.both;
  if (tested) return PROOF.test;
  return modelled ? PROOF.model : PROOF.none;
}

interface Asked { plan: PlanItem[]; before: Before | null; proofs: Proofs }
function marked(graph: CodeGraph, lines: Map<string, Touched>, { plan, before, proofs }: Asked): Map<string, ChangedUnit> {
  const wanted = new Map(plan.map((item) => [idOf(item), item]));
  const read = graph.units.map((unit): ChangedUnit => {
    const change = changeOf(unit, lines.get(unit.file));
    return { ...unit, change, patch: change === CHANGE.same ? [] : patchOf(unit, lines.get(unit.file)), planned: PLANNED.none, why: '', proof: proofOf(unit, change, proofs) };
  });
  const known = new Set(read.map((unit) => unit.id));
  const all = new Map([...read, ...(before ? removedOf(before, (id) => known.has(id)) : [])].map((unit): [string, ChangedUnit] => {
    const item = wanted.get(unit.id);
    return [unit.id, { ...unit, planned: plannedOf(unit, item, plan.length > 0), why: item?.why ?? '' }];
  }));
  for (const item of plan) if (!all.has(idOf(item))) all.set(idOf(item), ghost(item));
  return all;
}

export function changeMap(graph: CodeGraph, diff: string, asked: Asked): ChangeMap {
  const { plan, before } = asked;
  const lines = touchedLines(diff);
  const all = marked(graph, lines, asked);
  const gone = (id: string) => all.get(id)?.change === CHANGE.removed;
  const uses = [...graph.uses, ...(before?.graph.uses.filter((use) => gone(use.from) || gone(use.to)) ?? [])];
  const changed = [...all.values()].filter((unit) => unit.change !== CHANGE.same || unit.planned === PLANNED.waiting);
  const kept = new Map(changed.slice(0, MAX_CHANGED).map((unit) => [unit.id, unit]));
  const near = new Map<string, ChangedUnit>();
  for (const use of uses) {
    const other = kept.has(use.from) ? all.get(use.to) : kept.has(use.to) ? all.get(use.from) : undefined;
    if (other && !kept.has(other.id) && other.kind !== UNIT_KIND.value) near.set(other.id, other);
  }
  const focus = new Set(kept.keys());
  for (const unit of [...near.values()].slice(0, MAX_NEAR)) kept.set(unit.id, unit);
  const read = new Set(graph.units.map((unit) => unit.file));
  return {
    units: [...kept.values()],
    uses: uses.filter((use) => kept.has(use.from) && kept.has(use.to) && (focus.has(use.from) || focus.has(use.to))),
    analysed: graph.analysed,
    missing: graph.missing,
    hidden: changed.length + near.size - kept.size,
    unread: [...lines.keys()].filter((path) => !read.has(path)).slice(0, MAX_UNREAD),
    plan: plan.length,
    bare: changed.filter((unit) => unit.proof === PROOF.none).length,
  };
}
