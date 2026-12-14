import { isAbsolute, relative, resolve } from 'node:path';
import { PATCH_TOOL, patchPaths } from '../agents/adapters/duckdock/patchText.js';
import { DUCKDOCK_TOOL } from '../platform/toolServer.js';
import { fileWriters } from './policy.js';

export interface Action { kind: string; subject: string; why: string }
const SHELL_TOOLS = new Set(['Bash', 'BashSession']);
const OUTSIDE_TOOLS = 'mcp__';
const WRITERS = new Set(fileWriters());
const text = (value: unknown) => (typeof value === 'string' ? value : '');

function writtenPaths(tool: string, input: Record<string, unknown>, folder: string): string[] {
  const raw = tool === PATCH_TOOL ? patchPaths(text(input.input)) : [text(input.file_path) || text(input.notebook_path)];
  return raw.filter(Boolean).map((path) => relative(folder, isAbsolute(path) ? path : resolve(folder, path)));
}

export function actionsOf(tool: string, input: Record<string, unknown>, folder: string): Action[] {
  const why = text(input.description);
  if (SHELL_TOOLS.has(tool)) return [{ kind: 'command', subject: text(input.command), why }];
  if (WRITERS.has(tool)) return writtenPaths(tool, input, folder).map((subject) => ({ kind: 'edit', subject, why }));
  if (tool.startsWith(OUTSIDE_TOOLS) && !tool.startsWith(DUCKDOCK_TOOL)) return [{ kind: 'tool', subject: tool, why }];
  return [];
}
