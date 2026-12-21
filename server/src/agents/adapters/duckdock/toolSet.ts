import { fileTools } from './fileTools.js';
import type { LoopTool } from './loop.js';
import { patchTool } from './patchTool.js';
import { planTool } from './planTool.js';
import { searchTools } from './searchTools.js';
import { shellTools, type ShellPlace } from './shellTool.js';
import { webFetchTool } from './webFetch.js';
import { webSearchTool, type Search } from './webSearch.js';

const PATCH_REPLACES = new Set(['Write', 'Edit', 'MultiEdit']);

export function editsByPatch(model: string): boolean {
  const id = model.toLowerCase();
  return id.includes('gpt-') && !id.includes('oss') && !id.includes('gpt-4');
}

function editingTools(place: ShellPlace, model: string): LoopTool[] {
  const files = fileTools(place.scope);
  return editsByPatch(model) ? [...files.filter((tool) => !PATCH_REPLACES.has(tool.name)), patchTool(place.scope)] : files;
}

export interface Builtins { tools: LoopTool[]; close(): void }

export function builtinTools(place: ShellPlace, model: string, search: Search | null = null): Builtins {
  const shell = shellTools(place);
  return { tools: [...editingTools(place, model), ...searchTools(place.scope), ...shell.tools, webFetchTool(place.pages ?? null), ...(search ? [webSearchTool(search)] : []), planTool()], close: shell.close };
}
