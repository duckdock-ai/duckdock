import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { RuntimeCommand, ToolSpec } from './types.js';

export interface SkillRef { name: string; description: string; path: string; plugin?: string; root?: string; data?: string; hint?: string }
export interface PluginAgent { name: string; plugin: string; description: string; prompt: string; tools: string[] }
export interface PluginHook { plugin: string; event: string; matcher: string; command: string; timeout: number; async: boolean; env: Record<string, string> }
export interface PluginParts { skills: SkillRef[]; commands: SkillRef[]; agents: PluginAgent[]; hooks: PluginHook[]; mcp: Record<string, ToolSpec> }
export interface SkillPlace { projectDir: string; sessionId?: string; effort?: string }

export const NO_PLUGIN_PARTS: PluginParts = { skills: [], commands: [], agents: [], hooks: [], mcp: {} };
export const SKILL_FILE = 'SKILL.md';
const FRONT = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
const VARIABLE = /\$\{(CLAUDE_PLUGIN_ROOT|PLUGIN_ROOT|CLAUDE_PLUGIN_DATA|PLUGIN_DATA|CLAUDE_SKILL_DIR|CLAUDE_PROJECT_DIR|CLAUDE_SESSION_ID|CLAUDE_EFFORT)\}/g;
const INDEXED = /\$ARGUMENTS\[(\d+)\]|\$(\d+)(?!\w)/g;
const WHOLE = /\$ARGUMENTS(?![[\w])/g;
const HAS_WHOLE = /\$ARGUMENTS(?![[\w])/;
const CALLED = /^\/([\w.-]+(?::[\w.-]+)?)(?:[ \t]+(.*))?$/m;
const WORD = /"([^"]*)"|'([^']*)'|(\S+)/g;
const PATTERN_SPECIAL = /[.*+?^${}()|[\]\\/]/g;
const COPIES = 'plugin-skills';
const SKILL_MAX_BYTES = 262_144;

export const pluginVariables = (root: string, data: string): Record<string, string> => ({ CLAUDE_PLUGIN_ROOT: root, PLUGIN_ROOT: root, CLAUDE_PLUGIN_DATA: data, PLUGIN_DATA: data });
export const namespaced = (ref: Pick<SkillRef, 'name' | 'plugin'>): string => (ref.plugin ? `${ref.plugin}:${ref.name}` : ref.name);

export function argumentsOf(text: string): string[] {
  return [...text.matchAll(WORD)].map((one) => one[1] ?? one[2] ?? one[3] ?? '');
}

function namedArguments(front: string): string[] {
  try {
    const read: unknown = Bun.YAML.parse(front);
    const list = read && typeof read === 'object' && 'arguments' in read ? read.arguments : null;
    return Array.isArray(list) ? list.filter((one): one is string => typeof one === 'string') : [];
  } catch {
    return [];
  }
}

function withArguments(body: string, given: string, named: string[]): string {
  const words = argumentsOf(given);
  const byName = named.map((name, at) => [name, words[at] ?? ''] as const).sort((a, b) => b[0].length - a[0].length);
  let used = false;
  let out = body.replace(INDEXED, (_, long: string | undefined, short: string | undefined) => { used = true; return words[Number(long ?? short)] ?? ''; });
  for (const [name, value] of byName) {
    const placeholder = new RegExp(`\\$${name.replace(PATTERN_SPECIAL, '\\$&')}(?!\\w)`, 'g');
    const replaced = out.replace(placeholder, value);
    if (replaced !== out) { used = true; out = replaced; }
  }
  if (HAS_WHOLE.test(out)) { used = true; out = out.replace(WHOLE, given); }
  return used || !given ? out : `${out}\n\nARGUMENTS: ${given}`;
}

export function skillText(ref: SkillRef, place: SkillPlace, given: string | null): string {
  const source = readFileSync(ref.path, 'utf8').slice(0, SKILL_MAX_BYTES);
  const front = FRONT.exec(source)?.[1] ?? '';
  const dir = dirname(ref.path);
  const known: Record<string, string> = { ...(ref.root ? pluginVariables(ref.root, ref.data ?? ref.root) : {}), CLAUDE_SKILL_DIR: dir, CLAUDE_PROJECT_DIR: place.projectDir, ...(place.sessionId ? { CLAUDE_SESSION_ID: place.sessionId } : {}), ...(place.effort ? { CLAUDE_EFFORT: place.effort } : {}) };
  const body = source.replace(FRONT, '').replace(VARIABLE, (whole, name: string) => known[name] ?? whole);
  return `Base directory for this skill: ${dir}\n\n${given === null ? body : withArguments(body, given, namedArguments(front))}`.trim();
}

export function calledSkill(prompt: string, parts: Pick<PluginParts, 'skills' | 'commands'>): { ref: SkillRef; given: string } | null {
  const called = CALLED.exec(prompt);
  if (!called?.[1]) return null;
  const asked = called[1];
  const all = [...parts.skills, ...parts.commands];
  const ref = all.find((one) => namespaced(one) === asked) ?? all.find((one) => one.name === asked);
  return ref ? { ref, given: (called[2] ?? '').trim() } : null;
}

export function withCalledSkill(prompt: string, parts: Pick<PluginParts, 'skills' | 'commands'> | undefined, place: SkillPlace): string {
  const called = parts ? calledSkill(prompt, parts) : null;
  if (!called) return prompt;
  return `${prompt}\n\n<command-name>/${namespaced(called.ref)}</command-name>\n${skillText(called.ref, place, called.given)}`;
}

export function writtenSkills(skills: SkillRef[], scratch: string, place: SkillPlace): SkillRef[] {
  return skills.map((ref) => {
    const path = join(scratch, COPIES, ref.plugin ?? '', ref.name, SKILL_FILE);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, skillText(ref, place, null));
    return { ...ref, path };
  });
}

export const pluginCommands = (parts: PluginParts | undefined): RuntimeCommand[] => [...(parts?.skills ?? []), ...(parts?.commands ?? [])].map((ref) => ({ name: namespaced(ref), description: ref.description, hint: ref.hint ?? '' }));

export const pluginRoots = (parts: PluginParts | undefined): string[] => [...new Set([...(parts?.skills ?? []), ...(parts?.commands ?? [])].flatMap((ref) => (ref.root ? [ref.root] : [])))];
