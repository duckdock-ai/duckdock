import type { CodeGraph } from './codeGraph.shared.js';
import { findModels, readModel } from './manifest.js';

const TEST = /(^|\/)(tests?|__tests__|specs?|e2e)\/|[._-](test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.[a-z]+$|Tests?\.(java|kt|cs|swift)$/;
export const isTest = (path: string): boolean => TEST.test(path);

export function reachedByTests(graph: CodeGraph): Set<string> {
  const next = new Map<string, string[]>();
  for (const use of graph.uses) next.set(use.from, [...(next.get(use.from) ?? []), use.to]);
  const waiting = graph.units.filter((unit) => isTest(unit.file)).map((unit) => unit.id);
  const reached = new Set(waiting);
  for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
    for (const to of next.get(at) ?? []) if (!reached.has(to)) { reached.add(to); waiting.push(to); }
  }
  return reached;
}

export function modelledFiles(root: string): Set<string> {
  const files = new Set<string>();
  for (const path of findModels(root, '')) {
    const model = readModel(root, path);
    if (!('fault' in model)) for (const covered of model.manifest.covers) files.add(covered);
  }
  return files;
}

export interface Proofs { tested: Set<string>; modelled: Set<string> }
export const proofsOf = (root: string, graph: CodeGraph): Proofs => ({ tested: reachedByTests(graph), modelled: modelledFiles(root) });
