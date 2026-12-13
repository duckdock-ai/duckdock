import { getProject, noteSkillLoaded } from '../db.js';
import { agentActor, run as execute } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import type { DockTool, ToolContext } from './memory.js';
import { skillFileRemove, skillFileWrite, skillLearn, skillPatch } from './skillCommands.js';
import { listSkills, readSkill, type Skill } from './skills.js';

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const library = (ctx: ToolContext): Skill[] => listSkills(getProject(ctx.projectId)?.repo_path).filter((s) => s.enabled);
const within = (ctx: ToolContext, name: string) => (ctx.skills ?? []).find((s) => s.name === name) ?? library(ctx).find((s) => s.name === name);
const unread = (name: string) => `Read "${name}" with skill_read first: the new text must be built on what it says now.`;

function kept(ctx: ToolContext, name: string, change: () => unknown): string {
  try { change(); } catch (e) { return e instanceof Error ? e.message : String(e); }
  ctx.outcome.saved.push(name);
  return JSON.stringify({ saved: name });
}

const onceRead = (ctx: ToolContext, name: string, change: () => unknown): string => (ctx.outcome.loaded.includes(name) ? kept(ctx, name, change) : unread(name));

const whole = { name: { type: 'string', description: 'Lowercase letters, digits and hyphens: the class of work' }, description: { type: 'string', description: 'One sentence saying when to use the skill' }, instructions: { type: 'string', description: 'The whole skill in Markdown' }, why: { type: 'string', description: 'One sentence: what in this work taught it' } };
const all = (args: Record<string, unknown>, ctx: ToolContext) => ({ name: str(args.name), description: str(args.description), instructions: str(args.instructions), why: str(args.why), project_id: ctx.projectId });

const skillRead: DockTool = {
  name: 'skill_read',
  roles: ['work', 'review'],
  description: 'Load a skill: its instructions and the list of its other files. Pass file to read one of those files. The skills attached to this work are listed in <available_skills>; skill_list shows the rest of the library.',
  inputSchema: { type: 'object', properties: { name: { type: 'string' }, file: { type: 'string', description: 'A path from the skill\'s file list; omit to get the skill itself' } }, required: ['name'] },
  run: (args, ctx) => {
    const skill = within(ctx, str(args.name));
    if (!skill) return m().skillNotFound(str(args.name));
    ctx.outcome.loaded.push(skill.name);
    if (!str(args.file)) noteSkillLoaded(skill.name);
    return readSkill(skill, str(args.file) || undefined);
  },
};

const skillList: DockTool = {
  name: 'skill_list',
  roles: ['work'],
  description: 'The skills of the library: name, what each is for, and whether the library can change it (own).',
  inputSchema: { type: 'object', properties: {} },
  run: (_args, ctx) => JSON.stringify(library(ctx).map((s) => ({ name: s.name, description: s.description, own: s.scope === 'dock' }))),
};

const skillCreate: DockTool = {
  name: 'skill_create',
  roles: ['work'],
  description: 'Make a new skill in the library for a class of work that no skill covers yet. Not for notes about this one task.',
  inputSchema: { type: 'object', properties: whole, required: ['name', 'description', 'instructions'] },
  run: (args, ctx) => {
    const asked = all(args, ctx);
    if (library(ctx).some((s) => s.name === asked.name)) return `The skill "${asked.name}" exists: read it and patch it.`;
    return kept(ctx, asked.name, () => execute(skillLearn, asked, agentActor(ctx)));
  },
};

const skillPatchTool: DockTool = {
  name: 'skill_patch',
  roles: ['work'],
  description: skillPatch.description,
  inputSchema: { type: 'object', properties: { name: { type: 'string' }, old: { type: 'string' }, fresh: { type: 'string' }, why: { type: 'string', description: 'One sentence: what in this work taught it' } }, required: ['name', 'old', 'fresh'] },
  run: (args, ctx) => onceRead(ctx, str(args.name), () => execute(skillPatch, { name: str(args.name), old: typeof args.old === 'string' ? args.old : '', fresh: typeof args.fresh === 'string' ? args.fresh : '', why: str(args.why), project_id: ctx.projectId }, agentActor(ctx))),
};

const skillEdit: DockTool = {
  name: 'skill_edit',
  roles: ['work'],
  description: 'Replace the whole text of a skill the library owns. Use it only when a patch cannot say the change.',
  inputSchema: { type: 'object', properties: whole, required: ['name', 'description', 'instructions'] },
  run: (args, ctx) => {
    const asked = all(args, ctx);
    if (!library(ctx).some((s) => s.name === asked.name)) return m().skillNotFound(asked.name);
    if (!ctx.outcome.loaded.includes(asked.name)) return unread(asked.name);
    return kept(ctx, asked.name, () => execute(skillLearn, asked, agentActor(ctx)));
  },
};

const fileShape = { name: { type: 'string' }, file: { type: 'string', description: 'Path inside the skill: references/…, templates/…, scripts/… or assets/…' }, why: { type: 'string', description: 'One sentence: what in this work taught it' } };

const skillWriteFile: DockTool = {
  name: 'skill_write_file',
  roles: ['work'],
  description: 'Add or replace a supporting file of a skill the library owns. Use it for what is too long for SKILL.md: reference material, a template, a script. SKILL.md must say when to read the file.',
  inputSchema: { type: 'object', properties: { ...fileShape, text: { type: 'string' } }, required: ['name', 'file', 'text'] },
  run: (args, ctx) => onceRead(ctx, str(args.name), () => execute(skillFileWrite, { name: str(args.name), file: str(args.file), text: typeof args.text === 'string' ? args.text : '', why: str(args.why), project_id: ctx.projectId }, agentActor(ctx))),
};

const skillRemoveFile: DockTool = {
  name: 'skill_remove_file',
  roles: ['work'],
  description: 'Remove a supporting file of a skill the library owns, when SKILL.md no longer points to it.',
  inputSchema: { type: 'object', properties: fileShape, required: ['name', 'file'] },
  run: (args, ctx) => onceRead(ctx, str(args.name), () => execute(skillFileRemove, { name: str(args.name), file: str(args.file), why: str(args.why), project_id: ctx.projectId }, agentActor(ctx))),
};

export const skillTools: DockTool[] = [skillRead, skillList, skillCreate, skillPatchTool, skillEdit, skillWriteFile, skillRemoveFile];
