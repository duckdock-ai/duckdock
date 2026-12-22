import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { getSetting, setSetting, skillUsage, type SkillUsage } from '../db.js';
import { referencedSkills } from '../db/skillNames.js';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { SERVER_FILES } from '../platform/serverFiles.js';
import { DAY_MS } from '../platform/units.js';
import { escapeMarkup } from '../platform/markup.js';
import { listOf, readJson } from '../platform/stored.js';
import { WORKER_SKILL } from './skills.shared.js';

export type SkillSource = 'project' | 'dock' | 'user' | 'plugin' | 'bundled';
export const OUTSIDE_SOURCES = ['user', 'plugin'] as const;
export type OutsideSource = (typeof OUTSIDE_SOURCES)[number];
export interface Skill {
  name: string; description: string;
  scope: SkillSource;
  origin: string;
  learned: string;
  path: string;
  enabled: boolean;
  sourceOn: boolean;
  pinned: boolean;
  loaded: number;
  lastLoaded: number | null;
  stale: boolean;
  archived: boolean;
  unmet: Unmet[];
  shadowed: string[];
}

export interface Needs { bins: string[]; env: string[]; os: string[] }
export interface Unmet { kind: 'bin' | 'env' | 'os'; name: string }
const listed = (value: string) => value.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
const onPath = (bin: string) => (process.env.PATH ?? '').split(delimiter).some((dir) => dir && existsSync(join(dir, bin)));
export function unmetOf(needs: Needs): Unmet[] {
  return [
    ...needs.bins.filter((bin) => !onPath(bin)).map((name): Unmet => ({ kind: 'bin', name })),
    ...needs.env.filter((name) => !process.env[name]).map((name): Unmet => ({ kind: 'env', name })),
    ...(needs.os.length && !needs.os.includes(process.platform) ? [{ kind: 'os' as const, name: needs.os.join(', ') }] : []),
  ];
}
export function skillHead(text: string) {
  const head = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
  const folded = (key: string) => head.match(new RegExp(`^${key}:[ \\t]*[>|][-+]?[ \\t]*\\r?\\n((?:[ \\t]+.*(?:\\r?\\n|$))+)`, 'm'))?.[1]?.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).join(' ');
  const field = (key: string) => folded(key) ?? head.match(new RegExp(`^${key}:[ \\t]*(.+)$`, 'm'))?.[1]?.trim().replace(/^["']|["']$/g, '') ?? '';
  return { name: field('name'), description: field('description').slice(0, DESCRIPTION_LENGTH), learned: field('learned'), needs: { bins: listed(field('requires-bins')), env: listed(field('requires-env')), os: listed(field('requires-os')) } };
}

const MAX_DEPTH = 4;
const DESCRIPTION_LENGTH = 300;
const SKILL_TEXT_LIMIT = 60_000;
const FILE_LIST_LIMIT = 60;

type Found = Omit<Skill, 'enabled' | 'sourceOn' | 'pinned' | 'loaded' | 'lastLoaded' | 'stale' | 'archived' | 'shadowed'>;
const CLAUDE_FOLDER = '.claude';
const AGENTS_FOLDER = '.agents';
const SKILLS_FOLDER = 'skills';
const skillRoots = (base: string): string[] => [join(base, CLAUDE_FOLDER, SKILLS_FOLDER), join(base, AGENTS_FOLDER, SKILLS_FOLDER)];
const STALE_AFTER_DAYS = 14;
const ARCHIVE_AFTER_DAYS = 30;
const OFF = 'skills_off';
export const skillsOff = (): string[] => readJson(getSetting(OFF), listOf(z.string()), []);
const SOURCES_OFF = 'skill_sources_off';
export const skillSourcesOff = (): string[] => readJson(getSetting(SOURCES_OFF), listOf(z.string()), []);
export function setSkillSourceEnabled(source: OutsideSource, enabled: boolean) {
  const others = skillSourcesOff().filter((one) => one !== source);
  setSetting(SOURCES_OFF, JSON.stringify(enabled ? others : [...others, source]));
}
const ARCHIVED = 'skills_archived';
const skillsArchived = (): string[] => readJson(getSetting(ARCHIVED), listOf(z.string()), []);
export function setSkillEnabled(name: string, enabled: boolean, archived = false) {
  const others = skillsOff().filter((n) => n !== name);
  setSetting(OFF, JSON.stringify(enabled ? others : [...others, name]));
  const kept = skillsArchived().filter((n) => n !== name);
  setSetting(ARCHIVED, JSON.stringify(archived && !enabled ? [...kept, name] : kept));
}

function idleDays(skill: Found, usage: SkillUsage | undefined, now: number): number {
  let written = 0;
  try { written = statSync(skill.path).mtimeMs; } catch { written = now; }
  return (now - Math.max(written, usage?.last_loaded ?? 0, usage?.last_changed ?? 0)) / DAY_MS;
}

export function archiveUnusedSkills(now = Date.now()): string[] {
  const kept = referencedSkills();
  const unused = listSkills(undefined, now).filter((s) => s.learned && s.enabled && !s.pinned && !kept.has(s.name) && s.idle >= ARCHIVE_AFTER_DAYS).map((s) => s.name);
  for (const name of unused) setSkillEnabled(name, false, true);
  return unused;
}

const PINNED = 'skills_pinned';
export const skillsPinned = (): string[] => readJson(getSetting(PINNED), listOf(z.string()), []);
export function setSkillPinned(name: string, pinned: boolean) {
  const others = skillsPinned().filter((n) => n !== name);
  setSetting(PINNED, JSON.stringify(pinned ? [...others, name] : others));
}

function read(dir: string, scope: SkillSource, origin = '', depth = 0): Found[] {
  if (!existsSync(dir) || depth > MAX_DEPTH) return [];
  const out: Found[] = [];
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const path = join(dir, entry.name, 'SKILL.md');
    if (!existsSync(path)) { out.push(...read(join(dir, entry.name), scope, origin, depth + 1)); continue; }
    let head;
    try { head = skillHead(readFileSync(path, 'utf8')); } catch { continue; }
    out.push({ name: head.name || entry.name, description: head.description, scope, origin, learned: scope === 'dock' ? head.learned : '', path, unmet: unmetOf(head.needs) });
  }
  return out;
}

const installed = z.object({ installPath: z.string().optional().catch(undefined) });
const pluginsFile = z.object({ plugins: z.record(z.string(), z.union([z.array(installed), installed]).catch([])).default({}) });

function pluginSkills(): Found[] {
  const file = join(homedir(), '.claude', 'plugins', 'installed_plugins.json');
  if (!existsSync(file)) return [];
  try {
    const { plugins } = readJson(readFileSync(file, 'utf8'), pluginsFile, { plugins: {} });
    return Object.entries(plugins).flatMap(([key, value]) => {
      const root = (Array.isArray(value) ? value[0] : value)?.installPath;
      return root ? read(join(root, 'skills'), 'plugin', key.split('@')[0] ?? key) : [];
    });
  } catch { return []; }
}

export const dockSkillsDir = () => join(DUCKDOCK_HOME, 'skills');
const bundledSkillsDir = () => join(SERVER_FILES, 'skills');

export function listSkills(repoPath?: string, now = Date.now()): (Skill & { idle: number })[] {
  const all = [
    ...(repoPath ? skillRoots(repoPath).flatMap((dir) => read(dir, 'project')) : []),
    ...read(dockSkillsDir(), 'dock'),
    ...skillRoots(homedir()).flatMap((dir) => read(dir, 'user')),
    ...pluginSkills(),
    ...read(bundledSkillsDir(), 'bundled'),
  ];
  const first = new Map<string, Found>();
  const shadowed = new Map<string, string[]>();
  for (const s of all) {
    if (first.has(s.name)) shadowed.set(s.name, [...(shadowed.get(s.name) ?? []), s.path]);
    else first.set(s.name, s);
  }
  const off = skillsOff();
  const sourcesOff = skillSourcesOff();
  const pinned = skillsPinned();
  const used = new Map(skillUsage().map((u) => [u.skill, u]));
  const archived = skillsArchived();
  const kept = referencedSkills();
  const told = (s: Found) => {
    const idle = s.learned ? idleDays(s, used.get(s.name), now) : 0;
    const sourceOn = !sourcesOff.includes(s.scope);
    const enabled = sourceOn && !off.includes(s.name);
    return { ...s, shadowed: shadowed.get(s.name) ?? [], enabled, sourceOn, pinned: pinned.includes(s.name), loaded: used.get(s.name)?.loaded ?? 0, lastLoaded: used.get(s.name)?.last_loaded ?? null, idle, stale: enabled && !pinned.includes(s.name) && !kept.has(s.name) && idle >= STALE_AFTER_DAYS, archived: archived.includes(s.name) };
  };
  return [...first.values()].sort((a, b) => a.name.localeCompare(b.name)).map(told);
}


export function runSkills(project: { id: string; repo_path: string }, names: string[], nativeProject: boolean): Skill[] {
  const wanted = new Set(names);
  return listSkills(project.repo_path).filter((s) => s.enabled && !s.unmet.length && (wanted.has(s.name) || s.learned === project.id) && !(nativeProject && s.scope === 'project'));
}

const workerPointer = (skill: string) => `You work on this task inside DuckDock: how to hand in work, when to ask the person or decide, how to find and keep the project knowledge, how to cite references and keep results, the sandbox, installing packages and reaching hosts, and how to get access, and the limits are in the skill ${skill}; load it with skill_read, name "${skill}", and then the reference it names with its path as file, when you reach that moment.`;
export interface TaskSkills { skills: Skill[]; listed: Skill[]; pointer: string }
export function taskSkills(project: { id: string; repo_path: string }, names: string[], nativeProject: boolean): TaskSkills {
  const skills = runSkills(project, [WORKER_SKILL, ...names], nativeProject);
  const listed = skills.filter((s) => s.name !== WORKER_SKILL);
  return { skills, listed, pointer: listed.length < skills.length ? workerPointer(WORKER_SKILL) : '' };
}

const PROMPT_BUDGET_CHARS = 6000;
const SHORTEST_DESCRIPTION = 60;
export function skillsPrompt(skills: Skill[]): string {
  if (!skills.length) return '';
  const full = skills.reduce((sum, s) => sum + s.name.length + s.description.length, 0);
  const room = Math.max(SHORTEST_DESCRIPTION, Math.floor((PROMPT_BUDGET_CHARS - skills.reduce((sum, s) => sum + s.name.length, 0)) / skills.length));
  const fitted = full <= PROMPT_BUDGET_CHARS ? skills : skills.map((s) => (s.description.length > room ? { ...s, description: `${s.description.slice(0, room)}…` } : s));
  return [
    ...(fitted === skills ? [] : ['There are many skills, so their descriptions below are shortened; skill_read(name) gives the full text.']),
    'Skills attached to this work are listed in <available_skills>. Before work a skill covers, load it with the duckdock tool skill_read(name) and follow it. Load only what fits; do not load a skill "just in case".',
    '<available_skills>',
    ...fitted.map((s) => `  <skill>\n    <name>${escapeMarkup(s.name)}</name>${s.description ? `\n    <description>${escapeMarkup(s.description)}</description>` : ''}\n  </skill>`),
    '</available_skills>',
  ].join('\n');
}

function filesOf(dir: string, base = dir, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (out.length >= FILE_LIST_LIMIT) break;
    if (entry.name.startsWith('.')) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) filesOf(path, base, out);
    else if (entry.name !== 'SKILL.md') out.push(relative(base, path));
  }
  return out;
}

export const skillDir = (skill: Pick<Skill, 'path'>) => resolve(skill.path, '..');
export function skillFile(skill: Skill, file: string): string | null {
  const dir = skillDir(skill);
  const target = resolve(dir, file);
  if (!target.startsWith(dir + sep) || !existsSync(target) || !statSync(target).isFile()) return null;
  return readFileSync(target, 'utf8').slice(0, SKILL_TEXT_LIMIT);
}
export const skillCard = (skill: Skill) => ({ text: readFileSync(skill.path, 'utf8').slice(0, SKILL_TEXT_LIMIT), files: filesOf(skillDir(skill)) });

export function readSkill(skill: Skill, file?: string): string {
  if (file) return skillFile(skill, file) ?? `No such file in the skill "${skill.name}".`;
  const { text, files: others } = skillCard(skill);
  return [
    text,
    others.length ? `\n---\nOther files of this skill, read one with skill_read(name, file):\n${others.map((f) => `- ${f}`).join('\n')}\nThey live outside your working copy: read them through skill_read, do not open or run them by path.` : '',
  ].join('\n');
}
