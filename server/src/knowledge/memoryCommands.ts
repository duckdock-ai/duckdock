import { signed } from './provenance.js';
import { z } from 'zod';
import { rewriteFragment } from '../agents/assist.js';
import { CommandError, define, forbiddenText } from '../platform/command.js';
import { deleteMemory, getMemory, getProject, lastConfirmed, MEMORY_KINDS, placeMemory, saveMemory, type MemoryEntry, confirmMemory } from '../db.js';
import { saveFile } from '../platform/files.js';
import { m } from '../platform/i18n.js';
import { editSection, saveEdited } from './memory.js';

const MEMORY_STATUSES = ['active', 'obsolete'] as const;
const ICON_LENGTH = 8;
const NO_VERSION = -1;

const words = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const liesUnder = (page: MemoryEntry | undefined, id: string): boolean => !!page && (page.id === id || liesUnder(page.parent_id ? getMemory(page.parent_id) : undefined, id));

export const memorySave = define({
  name: 'memory.save',
  effect: 'write',
  description: 'Create a page of the project knowledge (kind plan, decision, standard, gotcha, note or area; a confirmed standard or gotcha is given to every worker before it starts), or rewrite one by id. A project has one plan: saving a plan replaces it. An edit names the version it started from (base_version): when the page changed meanwhile, changes to different sections are merged and changes to the same section are refused, unless force is true.',
  input: z.object({
    project_id: z.string(),
    id: z.string().optional(),
    kind: z.enum(MEMORY_KINDS),
    title: z.string().trim().min(1),
    body: z.string().default(''),
    parent_id: z.string().nullish(),
    status: z.enum(MEMORY_STATUSES).optional(),
    base_version: z.number().int().optional(),
    force: z.boolean().default(false),
  }),
  run: ({ project_id, id, kind, title, body, parent_id, status, base_version, force }, actor): MemoryEntry => {
    if (!getProject(project_id)) throw new CommandError('not_found', m().projectMissing);
    const entry = { project_id, kind, title, body, ...signed(actor), ...(parent_id ? { parent_id } : {}), ...(status ? { status } : {}) };
    if (!id) return saveMemory(entry);
    return saveEdited({ ...entry, id }, base_version ?? NO_VERSION, force);
  },
  touches: ({ id }, saved) => [{ kind: 'page', id: saved.id, act: id ? 'changes' : 'creates' }],
});

export const memorySection = define({
  name: 'memory.section',
  effect: 'write',
  description: 'Rewrite one section of a page of the project knowledge and leave the rest untouched: section is the id of the section; to add a section omit it and give heading.',
  input: z.object({ project_id: z.string(), id: z.string(), section: z.string().optional(), heading: z.string().optional(), body: z.string() }),
  run: ({ project_id, id, section, heading, body }, actor) => editSection({ projectId: project_id, taskId: null, ...signed(actor) }, id, section, heading, { body }),
  touches: ({ id }) => [{ kind: 'page', id, act: 'changes' }],
});

export const memoryPlace = define({
  name: 'memory.place',
  effect: 'write',
  description: 'Move a page of the project knowledge under another page (parent_id; null for the top level) or to a place among its siblings (position), pin it, or set its icon. Only the fields given change; the text of the page is not touched.',
  input: z.object({
    id: z.string(),
    parent_id: z.string().nullable().optional(),
    position: z.number().optional(),
    pinned: z.boolean().optional(),
    icon: z.string().transform((icon) => icon.trim().slice(0, ICON_LENGTH)).optional(),
  }),
  run: ({ id, parent_id, position, pinned, icon }) => {
    if (parent_id && liesUnder(getMemory(parent_id), id)) throw new CommandError('invalid', m().memoryUnderItself);
    placeMemory(id, { ...(parent_id !== undefined ? { parent_id } : {}), ...(position !== undefined ? { position } : {}), ...(pinned !== undefined ? { pinned } : {}), ...(icon !== undefined ? { icon } : {}) });
    return { ok: true };
  },
  touches: ({ id }) => [{ kind: 'page', id, act: 'changes' }],
});

export const memoryConfirm = define({
  name: 'memory.confirm', lead: 'never', effect: 'write',
  description: 'Confirm, as a person, a page of the project knowledge that an agent wrote: from then on agents take it as a rule of the project and not as a note to check.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor): MemoryEntry => {
    if (actor.kind !== 'operator') throw new CommandError('forbidden', forbiddenText());
    const page = confirmMemory(id);
    if (!page) throw new CommandError('not_found', m().memoryNotFound);
    return page;
  },
});

export const memoryDiscard = define({
  name: 'memory.discard', lead: 'never', effect: 'destructive',
  description: 'Discard, as a person, what agents wrote to a page of the project knowledge that no person has confirmed: the page goes back to its last version a person wrote or confirmed, and a page no person ever confirmed is deleted.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor): { page: MemoryEntry | null } => {
    if (actor.kind !== 'operator') throw new CommandError('forbidden', forbiddenText());
    const page = getMemory(id);
    if (!page) throw new CommandError('not_found', m().memoryNotFound);
    if (page.confirmed) throw new CommandError('conflict', m().memoryAlreadyConfirmed);
    const back = lastConfirmed(id, page.version);
    if (!back) { deleteMemory(id); return { page: null }; }
    return { page: saveMemory({ id, project_id: page.project_id, kind: page.kind, title: back.title, body: back.body, ...signed(actor) }) };
  },
});

export const memoryRemove = define({
  name: 'memory.remove',
  effect: 'destructive',
  description: 'Delete a page of the project knowledge with all its versions. The pages under it move up a level.',
  input: z.object({ id: z.string() }),
  run: ({ id }) => { deleteMemory(id); return { ok: true }; },
});

export const fileSave = define({
  name: 'file.save',
  effect: 'write',
  description: 'Store a picture for a document (a task description or a knowledge page): type is its media type (PNG, JPEG, WebP or GIF), data its bytes in base64. Returns the address the document refers to it by.',
  input: z.object({ type: z.string(), data: z.string() }),
  run: ({ type, data }) => {
    try { return { url: saveFile(type, data) }; } catch (e) { throw new CommandError('invalid', words(e)); }
  },
});

export const assistRewrite = define({
  name: 'assist.rewrite',
  effect: 'write',
  description: 'Rewrite a fragment of a document as asked: by a ready-made request (skill: improve, proofread, shorten or reformat) or by the person\'s own words (instruction). Returns the new text as a proposal; nothing is saved.',
  input: z.object({
    text: z.string().default(''),
    skill: z.string().optional(),
    instruction: z.string().optional(),
    title: z.string().optional(),
    outline: z.string().optional(),
    markdown: z.boolean().default(false),
  }),
  run: async (input) => {
    try { return { text: await rewriteFragment(input) }; } catch (e) { throw new CommandError('invalid', words(e)); }
  },
});
