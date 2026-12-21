import type { ChangeAnalysis } from './fingerprint.js';
import { PASS as UPDATE, type PassClass as UpdateAction } from './mapShapes.shared.js';

export interface UpdateDecision {
  action: UpdateAction;
  filesToReanalyze: string[];
  rerunArchitecture: boolean;
  rerunTour: boolean;
  reason: string;
}

const FULL_FROM_FILES = 30;
const FULL_FROM_SHARE = 0.5;
const ARCHITECTURE_FROM_FILES = 10;
const JOIN = '/';
const PERCENT = 100;

function topDirectory(filePath: string): string | null {
  const segments = filePath.split(JOIN);
  return segments.length > 1 ? segments[0] || null : null;
}

function topDirectories(files: Iterable<string>): Set<string> {
  const dirs = new Set<string>();
  for (const file of files) {
    const dir = topDirectory(file);
    if (dir) dirs.add(dir);
  }
  return dirs;
}

function detectDirectoryChanges(newFiles: string[], deletedFiles: string[], previousFiles: string[], currentFiles?: string[]): boolean {
  const before = new Set(previousFiles);
  for (const file of deletedFiles) before.add(file);
  const gone = new Set(deletedFiles);
  const after = currentFiles === undefined ? new Set(previousFiles.filter((file) => !gone.has(file))) : new Set(currentFiles);
  if (currentFiles === undefined) for (const file of newFiles) after.add(file);
  const beforeDirs = topDirectories(before);
  const afterDirs = topDirectories(after);
  if (beforeDirs.size !== afterDirs.size) return true;
  for (const dir of beforeDirs) if (!afterDirs.has(dir)) return true;
  return false;
}

function summarizeChanges(analysis: ChangeAnalysis): string {
  const parts: string[] = [];
  if (analysis.newFiles.length > 0) parts.push(`${analysis.newFiles.length} new`);
  if (analysis.deletedFiles.length > 0) parts.push(`${analysis.deletedFiles.length} deleted`);
  if (analysis.structurallyChangedFiles.length > 0) parts.push(`${analysis.structurallyChangedFiles.length} modified`);
  if (analysis.contentChangedFiles.length > 0) parts.push(`${analysis.contentChangedFiles.length} content changes`);
  return parts.join(', ');
}

function thresholdReason(byCount: boolean, byShare: boolean): string {
  if (byCount && byShare) return `>${FULL_FROM_FILES} files and >${FULL_FROM_SHARE * PERCENT}% of project`;
  return byCount ? `>${FULL_FROM_FILES} files` : `>${FULL_FROM_SHARE * PERCENT}% of project`;
}

export function classifyUpdate(analysis: ChangeAnalysis, totalFilesInGraph: number, previousFiles: string[] = [], currentFiles?: string[]): UpdateDecision {
  const { newFiles, deletedFiles, structurallyChangedFiles, contentChangedFiles } = analysis;
  const filesToReanalyze = [...new Set([...structurallyChangedFiles, ...newFiles, ...contentChangedFiles])];
  const changedCount = filesToReanalyze.length + deletedFiles.length;
  if (changedCount === 0) return { action: UPDATE.skip, filesToReanalyze: [], rerunArchitecture: false, rerunTour: false, reason: 'No changes detected' };
  const byCount = changedCount > FULL_FROM_FILES;
  const byShare = totalFilesInGraph > 0 && changedCount / totalFilesInGraph > FULL_FROM_SHARE;
  if (byCount || byShare) {
    return { action: UPDATE.full, filesToReanalyze, rerunArchitecture: true, rerunTour: true, reason: `${changedCount} files changed (${thresholdReason(byCount, byShare)}) — full rebuild recommended` };
  }
  const directories = detectDirectoryChanges(newFiles, deletedFiles, previousFiles, currentFiles);
  if (directories || changedCount > ARCHITECTURE_FROM_FILES) {
    return {
      action: UPDATE.architecture, filesToReanalyze, rerunArchitecture: true, rerunTour: true,
      reason: directories ? `Directory structure changed (${newFiles.length} new, ${deletedFiles.length} deleted files)` : `${changedCount} files changed — architecture re-analysis needed`,
    };
  }
  return { action: UPDATE.partial, filesToReanalyze, rerunArchitecture: false, rerunTour: false, reason: `${changedCount} file(s) require analysis: ${summarizeChanges(analysis)}` };
}
