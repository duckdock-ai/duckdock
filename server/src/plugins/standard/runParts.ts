import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { isNode, textOf, type JsonNode } from '../../platform/jsonish.shared.js';
import type { ToolSpec } from '../../agents/adapters/types.js';
import { pluginVariables, SKILL_FILE, type PluginAgent, type PluginHook, type PluginParts, type SkillRef } from '../../agents/adapters/pluginParts.js';
import { agentFiles, agentName, commandFilesOf, describedFile, findManifest, frontmatter, hooksOf, mcpServersOf, skillFolders } from './formats.js';

export type RunParts = PluginParts;

const PLACEHOLDER = /\$\{([^}:]+)(?::-([^}]*))?\}/g;
const FRONT = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/;
const LIST_SEPARATOR = /\s*,\s*/;
export const PLUGIN_HOOK_S = 600;
const AGENT_MAX_BYTES = 262_144;

export function filledIn(value: string, known: Record<string, string>): string {
  return value.replace(PLACEHOLDER, (whole, name: string, fallback: string | undefined) => known[name] ?? process.env[name] ?? fallback ?? whole);
}

const ownOnly = (value: string, known: Record<string, string>): string => value.replace(PLACEHOLDER, (whole, name: string) => known[name] ?? whole);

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

const HINT = 'argument-hint';
const hintOf = (path: string): string => { const given = frontmatter(readFileSync(path, 'utf8').slice(0, AGENT_MAX_BYTES))[HINT]; return Array.isArray(given) ? given.map(String).join(' ') : textOf(given); };

const listOf = (value: unknown): string[] => (typeof value === 'string' ? value.split(LIST_SEPARATOR).filter(Boolean) : Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []);

function agentOf(path: string, plugin: string, known: Record<string, string>): PluginAgent {
  const source = readFileSync(path, 'utf8').slice(0, AGENT_MAX_BYTES);
  const named = describedFile(path, agentName(path));
  return { name: named.name, plugin, description: named.description, prompt: ownOnly(source.replace(FRONT, ''), known).trim(), tools: listOf(frontmatter(source).tools) };
}

export function runPartsOf(folder: string, dataFolder: string, options: Record<string, unknown>): RunParts {
  const found = findManifest(folder);
  const plugin = textOf(found.manifest?.name) || basename(folder);
  const known: Record<string, string> = {
    ...pluginVariables(folder, dataFolder),
    ...Object.fromEntries(Object.entries(options).map(([key, value]) => [`user_config.${key}`, String(value)])),
  };
  const place = { plugin, root: folder, data: dataFolder };
  const skills: SkillRef[] = skillFolders(folder, found.dialect, found.manifest).map((dir) => ({ ...describedFile(join(dir, SKILL_FILE), basename(dir)), path: join(dir, SKILL_FILE), hint: hintOf(join(dir, SKILL_FILE)), ...place }));
  const commands: SkillRef[] = commandFilesOf(folder, found.dialect, found.manifest).map((file) => ({ ...describedFile(file.path, file.name), path: file.path, hint: hintOf(file.path), ...place }));
  const agents = agentFiles(folder, found.manifest).map((path) => agentOf(path, plugin, known));
  const read = hooksOf(folder, found.dialect, found.manifest);
  const hooks: PluginHook[] = (read.cursor ? [] : read.lines).filter((line) => line.runs).map((line) => ({
    plugin, event: line.event, matcher: line.matcher, command: ownOnly(line.command, known), timeout: line.timeout || PLUGIN_HOOK_S, async: line.async, env: pluginVariables(folder, dataFolder),
  }));
  const mcp = Object.fromEntries(Object.entries(mcpServersOf(folder, found.dialect, found.manifest)).flatMap(([name, spec]) => {
    const tool = toolSpecOf(spec, known);
    return tool ? [[name, tool]] : [];
  }));
  return { skills, commands, agents, hooks, mcp };
}
