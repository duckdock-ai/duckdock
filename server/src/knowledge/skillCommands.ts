import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, resolve, sep } from 'node:path';
import { z } from 'zod';
import { addSkillChange, forgetSkillUsage, getProject, getSetting, setSetting, getSkillChange, noteSkillChanged, skillChangesOf, undoSkillChange } from '../db.js';
import { announce } from '../platform/bus.js';
import { actorName, CommandError, define, mayManage, type Actor } from '../platform/command.js';
import type { DraftForm } from '../platform/draft.shared.js';
import { m } from '../platform/i18n.js';
import { DAY_MS } from '../platform/units.js';
import { threatsIn, workaroundsIn } from './skillGuard.js';
import { discard, editedSince, inspect, install, InstallRefused, originOf, type Inspection } from './skillInstall.js';
import { archiveUnusedSkills, dockSkillsDir, listSkills, OUTSIDE_SOURCES, setSkillEnabled, setSkillPinned, setSkillSourceEnabled, skillCard, skillDir, skillFile, type Skill } from './skills.js';

const MAX_FILES = 64;
const MAX_FILE_BYTES = 524_288;
const MAX_TOTAL_BYTES = 4_194_304;
const ENTRY = 'SKILL.md';
const slug = z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
const manage = (actor: Actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage); };
const changed = () => announce({ type: 'state' });

function installedOf(skill: Skill) {
  const origin = skill.scope === 'dock' ? originOf(skillDir(skill)) : null;
  return origin ? { source: origin.source, ref: origin.ref, commit: origin.commit, at: origin.at, edited: editedSince(skillDir(skill), origin) } : null;
}
const listed = (projectId?: string) => listSkills(projectId ? getProject(projectId)?.repo_path : undefined).map((skill) => ({ ...skill, installed: installedOf(skill) }));
function refused(e: unknown): never {
  if (e instanceof InstallRefused) throw new CommandError(e.reason === 'gone' ? 'not_found' : e.reason === 'taken' || e.reason === 'edited' ? 'conflict' : 'invalid', m().skillInstall[e.reason](e.message));
  throw e;
}
function found(name: string, projectId?: string): Skill {
  const skill = listed(projectId).find((s) => s.name === name);
  if (!skill) throw new CommandError('not_found', m().skillNotFound(name));
  return skill;
}
function own(name: string): Skill {
  const skill = found(name);
  if (skill.scope !== 'dock') throw new CommandError('invalid', m().skillNotOwn(name));
  return skill;
}
const nameIn = (text: string) => text.match(/^---\r?\n[\s\S]*?^name:\s*(.+)$[\s\S]*?\r?\n---/m)?.[1]?.trim().replace(/^["']|["']$/g, '') ?? '';
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
const SKILLS_PLACE = { view: 'customize', section: 'skills' } as const;
const textAt = (path: string | undefined) => (path && existsSync(path) ? readFileSync(path, 'utf8') : '');
const knownPath = (name: string, projectId?: string) => listed(projectId).find((s) => s.name === name)?.path;
const fileOf = (skill: Skill | undefined, file: string) => (skill ? resolve(skillDir(skill), file) : undefined);
const skillText = (name: string, description: string, instructions: string, learned = '') => `---\nname: ${name}\ndescription: ${oneLine(description)}\n${learned ? `learned: ${learned}\n` : ''}---\n\n${instructions}\n`;
const shownChange = (field: string, before: string, after: string): DraftForm => ({ place: SKILLS_PLACE, card: true, change: { field, before, after } });

export const skillList = define({
  name: 'skill.list',
  effect: 'read',
  description: 'The skills DuckDock knows: name, description, where each comes from (the project repository, the DuckDock library, the user folder, a plugin) and whether it is enabled. A disabled skill is not given to agents. Pass project_id to include the skills of that project.',
  input: z.object({ project_id: z.string().optional() }),
  run: ({ project_id }) => listed(project_id),
});

export const skillShow = define({
  name: 'skill.show',
  effect: 'read',
  description: 'One skill by name: its SKILL.md text and the list of its other files. Pass file to read one of those files instead.',
  input: z.object({ name: z.string(), project_id: z.string().optional(), file: z.string().optional() }),
  run: ({ name, project_id, file }) => {
    const skill = found(name, project_id);
    if (!file) return { skill, ...skillCard(skill), file: null };
    const text = skillFile(skill, file);
    if (text === null) throw new CommandError('not_found', m().skillNoFile(file));
    return { skill, text, files: [], file };
  },
});

export const skillEnable = define({
  name: 'skill.enable',
  effect: 'write',
  lead: 'draft',
  form: () => ({ place: SKILLS_PLACE, card: true }),
  description: 'Turn a skill on or off by name. A skill that is off stays in the list but is not given to any agent, even where it is attached.',
  input: z.object({ name: z.string(), enabled: z.boolean() }),
  run: ({ name, enabled }, actor) => {
    manage(actor);
    found(name);
    setSkillEnabled(name, enabled);
    if (enabled) noteSkillChanged(name);
    changed();
    return { ok: true };
  },
});

export const skillSource = define({
  name: 'skill.source',
  effect: 'write',
  lead: 'draft',
  form: () => ({ place: SKILLS_PLACE, card: true }),
  description: 'Turn a whole source of skills from outside DuckDock on or off: user (the person\'s own folders ~/.claude/skills and ~/.agents/skills) or plugin (skills of installed plugins). While a source is off, none of its skills is given to an agent or listed in its library, whatever each skill\'s own switch says; skills added there later stay off too.',
  input: z.object({ source: z.enum(OUTSIDE_SOURCES), enabled: z.boolean() }),
  run: ({ source, enabled }, actor) => {
    manage(actor);
    setSkillSourceEnabled(source, enabled);
    changed();
    return { ok: true };
  },
});

export const skillCreate = define({
  name: 'skill.create',
  effect: 'write',
  lead: 'draft',
  form: ({ name, description, instructions }) => shownChange('instructions', '', skillText(name, description, instructions)),
  description: 'Create a skill in the DuckDock library: a name of lowercase letters, digits and hyphens, a one-sentence description that says when to use it, and the instructions in Markdown.',
  input: z.object({ name: slug, description: z.string().trim().min(1), instructions: z.string().trim().min(1) }),
  run: ({ name, description, instructions }, actor) => {
    manage(actor);
    const dir = join(dockSkillsDir(), name);
    if (existsSync(dir) || listed().some((s) => s.name === name)) throw new CommandError('conflict', m().skillExists(name));
    write({ name, path: join(dir, ENTRY), next: skillText(name, description, instructions), op: OP.create, why: '', pinned: false }, actor);
    return { name };
  },
});

const MAX_SKILL_CHARS = 100_000;
const MAX_WHY_CHARS = 300;
const OP = { create: 'create', edit: 'edit', patch: 'patch', rollback: 'rollback', remove: 'remove' } as const;
const FILE_PLACES = ['references', 'templates', 'scripts', 'assets'];
const why = z.string().trim().max(MAX_WHY_CHARS).optional();

interface Writing { name: string; path: string; next: string; op: string; why: string; pinned: boolean; projectId?: string | undefined; file?: string }
function write(writing: Writing, actor: Actor): void {
  const { name, path, next } = writing;
  if (actor.kind === 'agent') {
    if (writing.pinned) throw new CommandError('invalid', m().skillPinned(name));
    const threats = threatsIn(next);
    if (threats.length) throw new CommandError('invalid', m().skillUnsafe(threats.map((threat) => m().skillThreats[threat]).join('; ')));
    const workarounds = workaroundsIn(next);
    if (workarounds.length) throw new CommandError('invalid', m().skillWorkaround(workarounds.map((one) => `«${one}»`).join('; ')));
  }
  const before = existsSync(path) ? readFileSync(path, 'utf8') : null;
  if (writing.op === OP.remove) rmSync(path, { force: true });
  else { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, next); }
  noteSkillChanged(name);
  addSkillChange({ skill: name, file: writing.file ?? ENTRY, op: before === null && writing.op === OP.edit ? OP.create : writing.op, actor: actorName(actor), task_id: actor.kind === 'agent' ? actor.taskId : null, project_id: writing.projectId ?? null, why: writing.why, before, after: next });
  changed();
}
const ONCE = 2;
const MAX_DESCRIPTION_CHARS = 1024;
const mayLearn = (actor: Actor) => actor.kind === 'agent' || mayManage(actor);
export const skillLearn = define({
  name: 'skill.learn',
  effect: 'write',
  lead: 'draft',
  form: ({ name, description, instructions, project_id }) => shownChange('instructions', textAt(knownPath(name, project_id)), skillText(name, description, instructions)),
  description: 'Save a lesson as a skill of the DuckDock library: create it, or replace the text of one the library owns. name: lowercase letters, digits and hyphens, the class of work; description: one sentence saying when to use it; instructions: the whole skill in Markdown. A skill created this way is offered to every agent of the project it was learned in.',
  input: z.object({ name: slug, description: z.string().trim().min(1).max(MAX_DESCRIPTION_CHARS), instructions: z.string().trim().min(1).max(MAX_SKILL_CHARS), project_id: z.string(), why }),
  run: ({ name, description, instructions, project_id, why: reason }, actor) => {
    if (!mayLearn(actor)) throw new CommandError('forbidden', m().needManage);
    const known = listed(project_id).find((s) => s.name === name);
    if (known && known.scope !== 'dock') throw new CommandError('invalid', m().skillNotOwn(name));
    const learned = known ? known.learned : project_id;
    const next = `---\nname: ${name}\ndescription: ${oneLine(description)}\n${learned ? `learned: ${learned}\n` : ''}---\n\n${instructions}\n`;
    write({ name, path: known?.path ?? join(dockSkillsDir(), name, ENTRY), next, op: known ? OP.edit : OP.create, why: reason ?? '', pinned: known?.pinned ?? false, projectId: project_id }, actor);
    return { name, created: !known };
  },
});

export const skillPatch = define({
  name: 'skill.patch',
  effect: 'write',
  lead: 'draft',
  form: ({ name, old, fresh, project_id }) => { const before = textAt(knownPath(name, project_id)); return shownChange('fresh', before, before.replace(old, () => fresh)); },
  description: 'Change one place of a skill the DuckDock library owns: `old` is the exact text to replace, it must occur once in the skill; `fresh` is what goes there. The header keeps its name.',
  input: z.object({ name: slug, old: z.string().min(1), fresh: z.string(), project_id: z.string().optional(), why }),
  run: ({ name, old, fresh, project_id, why: reason }, actor) => {
    if (!mayLearn(actor)) throw new CommandError('forbidden', m().needManage);
    const skill = found(name, project_id);
    if (skill.scope !== 'dock') throw new CommandError('invalid', m().skillNotOwn(name));
    const text = readFileSync(skill.path, 'utf8');
    if (text.split(old).length !== ONCE) throw new CommandError('invalid', m().skillPlaceNotOnce(name));
    const next = text.replace(old, () => fresh);
    if (nameIn(next) !== name) throw new CommandError('invalid', m().skillHeader(name));
    if (next.length > MAX_SKILL_CHARS) throw new CommandError('invalid', m().skillTooLong(MAX_SKILL_CHARS));
    write({ name, path: skill.path, next, op: OP.patch, why: reason ?? '', pinned: skill.pinned, projectId: project_id }, actor);
    return { name };
  },
});

const TENDED = 'skills_tended';
const TEND_EVERY_DAYS = 7;
export function tendSkills(now = Date.now()): string[] {
  if (now - Number(getSetting(TENDED) ?? 0) < TEND_EVERY_DAYS * DAY_MS) return [];
  setSetting(TENDED, String(now));
  const archived = archiveUnusedSkills(now);
  if (archived.length) changed();
  return archived;
}

function placeOf(skill: Skill, file: string): string {
  const parts = file.split('/');
  const dir = skillDir(skill);
  const path = resolve(dir, file);
  if (file.startsWith('/') || parts.includes('..') || parts.length < ONCE || !FILE_PLACES.includes(parts[0] ?? '') || !path.startsWith(dir + sep)) throw new CommandError('invalid', m().skillFilePlace(FILE_PLACES.join(', ')));
  return path;
}

export const skillFileWrite = define({
  name: 'skill.file.write',
  effect: 'write',
  lead: 'draft',
  form: ({ name, file, text }) => shownChange('text', textAt(fileOf(listed().find((s) => s.name === name), file)), text),
  description: 'Add or replace one supporting file of a skill of the DuckDock library: long reference material, a template, a script or an asset that SKILL.md points to. The path is relative to the skill and starts with references/, templates/, scripts/ or assets/.',
  input: z.object({ name: slug, file: z.string().trim().min(1), text: z.string(), project_id: z.string().optional(), why }),
  run: ({ name, file, text, project_id, why: reason }, actor) => {
    if (!mayLearn(actor)) throw new CommandError('forbidden', m().needManage);
    const skill = own(name);
    if (Buffer.byteLength(text) > MAX_FILE_BYTES) throw new CommandError('invalid', m().skillTooLarge);
    write({ name, path: placeOf(skill, file), next: text, op: OP.edit, why: reason ?? '', pinned: skill.pinned, projectId: project_id, file }, actor);
    return { name, file };
  },
});

export const skillFileRemove = define({
  name: 'skill.file.remove',
  effect: 'write',
  lead: 'draft',
  form: ({ name, file }) => shownChange('file', textAt(fileOf(listed().find((s) => s.name === name), file)), ''),
  description: 'Remove one supporting file of a skill of the DuckDock library. SKILL.md itself is not removed this way. The change is recorded and can be rolled back.',
  input: z.object({ name: slug, file: z.string().trim().min(1), project_id: z.string().optional(), why }),
  run: ({ name, file, project_id, why: reason }, actor) => {
    if (!mayLearn(actor)) throw new CommandError('forbidden', m().needManage);
    const skill = own(name);
    const path = placeOf(skill, file);
    if (!existsSync(path)) throw new CommandError('not_found', m().skillFileMissing(file));
    write({ name, path, next: '', op: OP.remove, why: reason ?? '', pinned: skill.pinned, projectId: project_id, file }, actor);
    return { name, file };
  },
});

export const skillPin = define({
  name: 'skill.pin',
  effect: 'write',
  lead: 'draft',
  form: () => ({ place: SKILLS_PLACE, card: true }),
  description: 'Pin a skill or let it go. Agents and the background review cannot change a pinned skill; people still can.',
  input: z.object({ name: z.string(), pinned: z.boolean() }),
  run: ({ name, pinned }, actor) => { manage(actor); found(name); setSkillPinned(name, pinned); changed(); return { ok: true }; },
});

export const skillHistory = define({
  name: 'skill.history',
  effect: 'read',
  description: 'The changes DuckDock recorded for a skill of its library, newest first: what was done, by whom, for which task and why, and whether the change was rolled back.',
  input: z.object({ name: z.string() }),
  run: ({ name }) => skillChangesOf(name),
});

export const skillRollback = define({
  name: 'skill.rollback',
  effect: 'write',
  description: 'Take back one recorded change of a skill: the text returns to what it was before that change, and a skill that the change created is removed. Works only while the skill still holds the text that change left.',
  input: z.object({ id: z.number().int() }),
  run: ({ id }, actor) => {
    manage(actor);
    const change = getSkillChange(id);
    if (!change) throw new CommandError('not_found', m().skillChangeMissing);
    const dir = join(dockSkillsDir(), change.skill);
    const path = join(dir, change.file);
    if ((existsSync(path) ? readFileSync(path, 'utf8') : '') !== change.after) throw new CommandError('conflict', m().skillChangedSince(change.skill));
    if (change.before === null) rmSync(change.file === ENTRY ? dir : path, { recursive: true, force: true });
    else { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, change.before); }
    undoSkillChange(change.id);
    addSkillChange({ skill: change.skill, file: change.file, op: OP.rollback, actor: actorName(actor), task_id: null, project_id: change.project_id, why: m().skillRolledBack(change.id), before: change.after, after: change.before ?? '' });
    changed();
    return { ok: true };
  },
});

export const skillEdit = define({
  name: 'skill.edit',
  effect: 'write',
  lead: 'draft',
  form: ({ name, text }) => shownChange('text', textAt(knownPath(name)), text),
  description: 'Replace the SKILL.md text of a skill from the DuckDock library. The text keeps its header with the same name.',
  input: z.object({ name: z.string(), text: z.string().min(1).max(MAX_FILE_BYTES) }),
  run: ({ name, text }, actor) => {
    manage(actor);
    const skill = own(name);
    if (nameIn(text) !== name) throw new CommandError('invalid', m().skillHeader(name));
    write({ name, path: skill.path, next: text, op: OP.edit, why: '', pinned: skill.pinned }, actor);
    return { ok: true };
  },
});

function placed(files: { path: string; base64: string }[]) {
  const parts = files.map((f) => ({ parts: normalize(f.path).split(sep).filter(Boolean), bytes: Buffer.from(f.base64, 'base64') }));
  if (parts.some((f) => f.parts.includes('..') || !f.parts.length)) throw new CommandError('invalid', m().skillBadPath);
  const top = parts[0]?.parts[0];
  const wrapped = parts.every((f) => f.parts.length > 1 && f.parts[0] === top);
  const laid = parts.map((f) => ({ path: (wrapped ? f.parts.slice(1) : f.parts).join(sep), bytes: f.bytes }));
  if (laid.some((f) => f.bytes.length > MAX_FILE_BYTES) || laid.reduce((sum, f) => sum + f.bytes.length, 0) > MAX_TOTAL_BYTES) throw new CommandError('invalid', m().skillTooLarge);
  return { laid, folder: wrapped ? top ?? '' : '' };
}

export const skillImport = define({
  name: 'skill.import',
  effect: 'write',
  lead: 'draft',
  form: () => ({ place: SKILLS_PLACE, card: true }),
  description: 'Add a skill to the DuckDock library from files: SKILL.md at the root together with its supporting files, or one folder that holds them. Each file is a path and its content in base64.',
  input: z.object({ files: z.array(z.object({ path: z.string().min(1), base64: z.string() })).min(1).max(MAX_FILES) }),
  run: ({ files }, actor) => {
    manage(actor);
    const { laid, folder } = placed(files);
    const entry = laid.find((f) => f.path === ENTRY);
    if (!entry) throw new CommandError('invalid', m().skillNoEntry);
    const name = slug.safeParse(nameIn(entry.bytes.toString('utf8')) || folder.toLowerCase());
    if (!name.success) throw new CommandError('invalid', m().skillBadName);
    const dir = join(dockSkillsDir(), name.data);
    if (existsSync(dir) || listed().some((s) => s.name === name.data)) throw new CommandError('conflict', m().skillExists(name.data));
    for (const f of laid) { mkdirSync(dirname(join(dir, f.path)), { recursive: true }); writeFileSync(join(dir, f.path), f.bytes); }
    changed();
    return { name: name.data, files: laid.length };
  },
});

export const skillInspect = define({
  name: 'skill.inspect',
  effect: 'write',
  description: 'Fetch skills from a git repository (https or ssh address, or a link to a folder of it) or from a folder on this computer into quarantine and report what is there, without installing: each skill with its files, what the check found in them (instructions to ignore rules, leaking secrets, destructive commands, hidden characters, binary files, links), what the skill needs on this computer, and whether a skill of that name is already installed. A set of skills is inspected whole. Give the id of the report to skill.install; a skill with findings is never installed.',
  input: z.object({ source: z.string().trim().min(1), ref: z.string().trim().default(''), path: z.string().trim().default('') }),
  run: async (at, actor): Promise<Inspection> => {
    manage(actor);
    try { return await inspect(at); } catch (e) { return refused(e); }
  },
});

export const skillInstall = define({
  name: 'skill.install',
  effect: 'destructive',
  description: 'Install into the DuckDock library the skills of a quarantine report made by skill.inspect: all of them, or the named ones. A skill with findings is refused, and so is a name already taken by another skill. A skill installed earlier from the same source is updated; when it was edited by hand since, pass overwrite to replace those edits.',
  input: z.object({ id: z.string(), names: z.array(z.string()).default([]), overwrite: z.boolean().default(false) }),
  run: ({ id, names, overwrite }, actor) => {
    manage(actor);
    try {
      const done = install(id, names, overwrite);
      changed();
      return { installed: done };
    } catch (e) { return refused(e); }
  },
});

export const skillDiscard = define({
  name: 'skill.discard',
  effect: 'write',
  description: 'Throw away a quarantine report of skill.inspect together with the fetched files.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => { manage(actor); discard(id); return { ok: true }; },
});

export const skillDelete = define({
  name: 'skill.delete',
  effect: 'destructive',
  description: 'Delete a skill of the DuckDock library with all its files. Skills from a repository, the user folder or a plugin are not deleted here.',
  input: z.object({ name: z.string() }),
  run: ({ name }, actor) => {
    manage(actor);
    const dir = skillDir(own(name));
    if (!dir.startsWith(dockSkillsDir() + sep)) throw new CommandError('invalid', m().skillNotOwn(name));
    rmSync(dir, { recursive: true, force: true });
    forgetSkillUsage(name);
    setSkillEnabled(name, true);
    changed();
    return { ok: true };
  },
});
