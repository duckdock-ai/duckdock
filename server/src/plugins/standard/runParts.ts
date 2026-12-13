import { join } from 'node:path';
import { isNode, textOf, type JsonNode } from '../../platform/jsonish.shared.js';
import type { ToolSpec } from '../../agents/adapters/types.js';
import type { SkillRef } from '../../agents/adapters/codexTools.js';
import { findManifest, mcpServersOf, skillFolders, describedFile } from './formats.js';

export interface RunParts { skills: SkillRef[]; mcp: Record<string, ToolSpec> }

const PLACEHOLDER = /\$\{([^}:]+)(?::-([^}]*))?\}/g;
const SKILL_FILE = 'SKILL.md';

export function filledIn(value: string, known: Record<string, string>): string {
  return value.replace(PLACEHOLDER, (whole, name: string, fallback: string | undefined) => known[name] ?? process.env[name] ?? fallback ?? whole);
}

const textMap = (value: unknown, known: Record<string, string>): Record<string, string> =>
  (isNode(value) ? Object.fromEntries(Object.entries(value).filter(([, one]) => typeof one === 'string' || typeof one === 'number').map(([key, one]) => [key, filledIn(String(one), known)])) : {});

function toolSpecOf(spec: JsonNode, known: Record<string, string>): ToolSpec | null {
  const url = textOf(spec.url);
  if (url && spec.type !== 'ws') return { type: 'http', url: filledIn(url, known), headers: textMap(spec.headers ?? spec.http_headers, known) };
  const command = textOf(spec.command);
  if (!command) return null;
  const args = Array.isArray(spec.args) ? spec.args.filter((one): one is string => typeof one === 'string').map((one) => filledIn(one, known)) : [];
  return { command: filledIn(command, known), args, env: textMap(spec.env, known) };
}

export function runPartsOf(folder: string, dataFolder: string, options: Record<string, unknown>): RunParts {
  const found = findManifest(folder);
  const known: Record<string, string> = {
    CLAUDE_PLUGIN_ROOT: folder, PLUGIN_ROOT: folder, CLAUDE_PLUGIN_DATA: dataFolder, PLUGIN_DATA: dataFolder,
    ...Object.fromEntries(Object.entries(options).map(([key, value]) => [`user_config.${key}`, String(value)])),
  };
  const skills = skillFolders(folder, found.dialect, found.manifest).map((dir) => ({ ...describedFile(join(dir, SKILL_FILE), dir), path: join(dir, SKILL_FILE) }));
  const mcp = Object.fromEntries(Object.entries(mcpServersOf(folder, found.dialect, found.manifest)).flatMap(([name, spec]) => {
    const tool = toolSpecOf(spec, known);
    return tool ? [[name, tool]] : [];
  }));
  return { skills, mcp };
}
