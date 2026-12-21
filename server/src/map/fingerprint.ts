import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { StructuralAnalysis } from './mapTypes.shared.js';

export const FINGERPRINT_ANALYSIS_POLICY = 'raw-bytes-v3';
const GROWTH_FROM = 1.5;
const SHRINK_FROM = 0.5;

const functionPrint = z.object({ name: z.string(), owner: z.string().nullable().optional(), params: z.array(z.string()), returnType: z.string().optional(), exported: z.boolean(), lineCount: z.number() });
const classPrint = z.object({ name: z.string(), methods: z.array(z.string()), properties: z.array(z.string()), exported: z.boolean(), lineCount: z.number() });
export const filePrint = z.object({
  filePath: z.string(),
  contentHash: z.string(),
  functions: z.array(functionPrint),
  classes: z.array(classPrint),
  imports: z.array(z.object({ source: z.string(), specifiers: z.array(z.string()) })),
  exports: z.array(z.string()),
  totalLines: z.number(),
  hasStructuralAnalysis: z.boolean(),
});
export type FunctionFingerprint = z.infer<typeof functionPrint>;
export type FileFingerprint = z.infer<typeof filePrint>;

export const CHANGE_LEVEL = { none: 'NONE', content: 'CONTENT', structural: 'STRUCTURAL' } as const;
export type ChangeLevel = (typeof CHANGE_LEVEL)[keyof typeof CHANGE_LEVEL];
export interface FileChangeResult { filePath: string; changeLevel: ChangeLevel; details: string[] }
export interface ChangeAnalysis {
  fileChanges: FileChangeResult[];
  newFiles: string[];
  deletedFiles: string[];
  structurallyChangedFiles: string[];
  contentChangedFiles: string[];
  unchangedFiles: string[];
}

export const contentHash = (content: string | Uint8Array): string => createHash('sha256').update(content).digest('hex');
const lineCountOf = (range: [number, number]) => range[1] - range[0] + 1;

export function extractFileFingerprint(filePath: string, content: string, analysis: StructuralAnalysis): FileFingerprint {
  const exportedNames = new Set(analysis.exports.map((e) => e.name));
  return {
    filePath,
    contentHash: contentHash(content),
    functions: analysis.functions.map((fn) => ({ name: fn.name, ...(fn.owner !== undefined ? { owner: fn.owner } : {}), params: [...fn.params], ...(fn.returnType !== undefined ? { returnType: fn.returnType } : {}), exported: exportedNames.has(fn.name), lineCount: lineCountOf(fn.lineRange) })),
    classes: analysis.classes.map((cls) => ({ name: cls.name, methods: [...cls.methods], properties: [...cls.properties], exported: exportedNames.has(cls.name), lineCount: lineCountOf(cls.lineRange) })),
    imports: analysis.imports.map((imp) => ({ source: imp.source, specifiers: [...imp.specifiers] })),
    exports: analysis.exports.map((e) => e.name),
    totalLines: content.split('\n').length,
    hasStructuralAnalysis: true,
  };
}

export function contentFingerprint(filePath: string, content: string): FileFingerprint {
  return { filePath, contentHash: contentHash(content), functions: [], classes: [], imports: [], exports: [], totalLines: content.split('\n').length, hasStructuralAnalysis: false };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (list: string[]) => [...list].sort();
const functionLabel = (fn: FunctionFingerprint | undefined) => (fn?.owner ? `${fn.owner}.${fn.name}` : fn?.name ?? '');

function groupFunctions(functions: FunctionFingerprint[]): Map<string, FunctionFingerprint[]> {
  const groups = new Map<string, FunctionFingerprint[]>();
  for (const fn of functions) {
    const key = JSON.stringify([fn.owner ?? null, fn.name]);
    groups.set(key, [...(groups.get(key) ?? []), fn]);
  }
  return groups;
}

function pairDetails(oldFn: FunctionFingerprint, newFn: FunctionFingerprint): string[] {
  const label = functionLabel(newFn);
  const details: string[] = [];
  if (!same(oldFn.params, newFn.params)) details.push(`params changed: ${label}`);
  if (oldFn.returnType !== newFn.returnType) details.push(`return type changed: ${label}`);
  if (oldFn.exported !== newFn.exported) details.push(`export status changed: ${label}`);
  if (oldFn.lineCount > 0) {
    const ratio = newFn.lineCount / oldFn.lineCount;
    if (ratio > GROWTH_FROM || ratio < SHRINK_FROM) details.push(`significant size change: ${label} (${oldFn.lineCount} → ${newFn.lineCount} lines)`);
  }
  return details;
}

function functionDetails(oldFp: FileFingerprint, newFp: FileFingerprint): string[] {
  const details: string[] = [];
  const ownership = (functions: FunctionFingerprint[]) => functions.map((fn) => JSON.stringify([fn.name, fn.owner])).sort();
  if (!same(ownership(oldFp.functions), ownership(newFp.functions))) details.push('function ownership changed');
  const oldFuncs = groupFunctions(oldFp.functions);
  const newFuncs = groupFunctions(newFp.functions);
  for (const [key, fns] of newFuncs) if (!oldFuncs.has(key)) details.push(`new function: ${functionLabel(fns[0])}`);
  for (const [key, fns] of oldFuncs) if (!newFuncs.has(key)) details.push(`removed function: ${functionLabel(fns[0])}`);
  for (const [key, newGroup] of newFuncs) {
    const oldGroup = oldFuncs.get(key) ?? [];
    for (let i = 0; i < Math.min(oldGroup.length, newGroup.length); i++) {
      const oldFn = oldGroup[i];
      const newFn = newGroup[i];
      if (oldFn && newFn) details.push(...pairDetails(oldFn, newFn));
    }
  }
  return details;
}

function classDetails(oldFp: FileFingerprint, newFp: FileFingerprint): string[] {
  const details: string[] = [];
  const oldNames = new Set(oldFp.classes.map((c) => c.name));
  const newNames = new Set(newFp.classes.map((c) => c.name));
  for (const name of newNames) if (!oldNames.has(name)) details.push(`new class: ${name}`);
  for (const name of oldNames) if (!newNames.has(name)) details.push(`removed class: ${name}`);
  for (const newCls of newFp.classes) {
    const oldCls = oldFp.classes.find((c) => c.name === newCls.name);
    if (!oldCls) continue;
    if (!same(sorted(oldCls.methods), sorted(newCls.methods))) details.push(`methods changed: ${newCls.name}`);
    if (!same(sorted(oldCls.properties), sorted(newCls.properties))) details.push(`properties changed: ${newCls.name}`);
    if (oldCls.exported !== newCls.exported) details.push(`export status changed: ${newCls.name}`);
  }
  return details;
}

function surfaceDetails(oldFp: FileFingerprint, newFp: FileFingerprint): string[] {
  const importsOf = (fp: FileFingerprint) => fp.imports.map((i) => `${i.source}:${sorted(i.specifiers).join(',')}`).sort();
  const details: string[] = [];
  if (!same(importsOf(oldFp), importsOf(newFp))) details.push('imports changed');
  if (!same(sorted(oldFp.exports), sorted(newFp.exports))) details.push('exports changed');
  return details;
}

export function compareFingerprints(oldFp: FileFingerprint, newFp: FileFingerprint): FileChangeResult {
  const filePath = newFp.filePath;
  if (oldFp.contentHash === newFp.contentHash) return { filePath, changeLevel: CHANGE_LEVEL.none, details: [] };
  if (!oldFp.hasStructuralAnalysis || !newFp.hasStructuralAnalysis) return { filePath, changeLevel: CHANGE_LEVEL.structural, details: ['no structural analysis available — conservative classification'] };
  if ([...oldFp.functions, ...newFp.functions].some((fn) => fn.owner === null)) return { filePath, changeLevel: CHANGE_LEVEL.structural, details: ['unresolved function ownership — conservative classification'] };
  const details = [...functionDetails(oldFp, newFp), ...classDetails(oldFp, newFp), ...surfaceDetails(oldFp, newFp)];
  if (details.length > 0) return { filePath, changeLevel: CHANGE_LEVEL.structural, details };
  return { filePath, changeLevel: CHANGE_LEVEL.content, details: ['content changed; semantic analysis required'] };
}

export interface ChangeAsk { changed: string[]; existing: Map<string, FileFingerprint>; current: (filePath: string) => FileFingerprint | null }

export function analyzeChanges(ask: ChangeAsk): ChangeAnalysis {
  const analysis: ChangeAnalysis = { fileChanges: [], newFiles: [], deletedFiles: [], structurallyChangedFiles: [], contentChangedFiles: [], unchangedFiles: [] };
  for (const filePath of ask.changed) {
    const oldFp = ask.existing.get(filePath);
    const newFp = ask.current(filePath);
    if (!newFp) {
      if (oldFp) { analysis.deletedFiles.push(filePath); analysis.fileChanges.push({ filePath, changeLevel: CHANGE_LEVEL.structural, details: ['file deleted'] }); }
      continue;
    }
    if (!oldFp) { analysis.newFiles.push(filePath); analysis.fileChanges.push({ filePath, changeLevel: CHANGE_LEVEL.structural, details: ['new file'] }); continue; }
    const result = compareFingerprints(oldFp, newFp);
    analysis.fileChanges.push(result);
    if (result.changeLevel === CHANGE_LEVEL.none) analysis.unchangedFiles.push(filePath);
    else if (result.changeLevel === CHANGE_LEVEL.content) analysis.contentChangedFiles.push(filePath);
    else analysis.structurallyChangedFiles.push(filePath);
  }
  return analysis;
}
