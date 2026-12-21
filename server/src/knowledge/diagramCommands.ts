import { signed } from './provenance.js';
import type { Signed } from '../db.js';
import { z } from 'zod';
import { CommandError, define } from '../platform/command.js';
import { getMemory, getProject, getTask, saveMemory, setPageData, taskDiagrams, type MemoryEntry } from '../db.js';
import { linkedPages } from './links.shared.js';
import { m } from '../platform/i18n.js';
import { applyOps, DiagramRefusal, EMPTY_DIAGRAM, ITEM_KINDS, MAX_ID_CHARS, MAX_MARKS, parseDiagram, printDiagram, SHAPES, TONES, WEIGHTS, type DiagramFault, type DiagramOp } from './diagram.shared.js';
import { readJson } from '../platform/stored.js';

const MAX_OPS = 200;
const id = z.string().trim().min(1).max(MAX_ID_CHARS);
const tone = z.enum(TONES);
const shape = z.enum(SHAPES);
const title = z.string().trim().min(1);
const n = z.number().int().min(1).max(MAX_MARKS);
const op: z.ZodType<DiagramOp> = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add'), kind: z.enum(ITEM_KINDS), title: title.optional(), id: id.optional(), tone: tone.optional(), shape: shape.optional(), group: id.optional() }),
  z.object({ op: z.literal('change'), id, title: title.optional(), tone: tone.nullable().optional(), shape: shape.nullable().optional(), group: id.nullable().optional() }),
  z.object({ op: z.literal('remove'), id }),
  z.object({ op: z.literal('link'), from: id, to: id, label: z.string().optional(), tone: tone.nullable().optional(), weight: z.union(WEIGHTS.map((one) => z.literal(one))).nullable().optional() }),
  z.object({ op: z.literal('unlink'), from: id, to: id }),
  z.object({ op: z.literal('mark'), n, text: title.optional(), items: z.array(id).optional() }),
  z.object({ op: z.literal('unmark'), n }),
  z.object({ op: z.literal('key'), tone, text: z.string().nullable() }),
]);

export const diagramOps = z.array(op).max(MAX_OPS);

const FAULT: { [K in DiagramFault['kind']]: (f: Extract<DiagramFault, { kind: K }>) => string } = {
  unknown: (f) => m().diagramUnknown(f.id),
  taken: (f) => m().diagramTaken(f.id),
  badId: (f) => m().diagramBadId(f.id),
  notGroup: (f) => m().diagramNotGroup(f.id),
  noTitle: (f) => m().diagramNoTitle(f.id),
  tooDeep: (f) => m().diagramTooDeep(f.id, f.limit),
  insideItself: (f) => m().diagramInsideItself(f.id),
  intoEntry: (f) => m().diagramIntoEntry(f.id),
  linkToItself: (f) => m().diagramLinkToItself(f.id),
  full: (f) => m().diagramFull(f.limit),
};
const said = <K extends DiagramFault['kind']>(f: Extract<DiagramFault, { kind: K }>) => FAULT[f.kind as K](f);

function diagramPage(pageId: string): MemoryEntry {
  const page = getMemory(pageId);
  if (!page) throw new CommandError('not_found', m().memoryNotFound);
  if (page.kind !== 'diagram') throw new CommandError('invalid', m().diagramNotDiagram(page.title));
  return page;
}

const refused = <T>(work: () => T): T => {
  try { return work(); } catch (e) {
    if (e instanceof DiagramRefusal) throw new CommandError('invalid', said(e.fault));
    throw e;
  }
};

export const editedBody = (page: Pick<MemoryEntry, 'body'>, ops: DiagramOp[]): string => refused(() => printDiagram(applyOps(parseDiagram(page.body), ops)));

export function changeDiagram(page: MemoryEntry, ops: DiagramOp[], by: Signed): MemoryEntry {
  const body = editedBody(page, ops);
  return saveMemory({ id: page.id, project_id: page.project_id, kind: 'diagram', title: page.title, body, ...by });
}

export function makeDiagram(at: { project_id: string; task_id?: string | undefined }, heading: string, ops: DiagramOp[], by: Signed): MemoryEntry {
  const body = refused(() => printDiagram(applyOps(EMPTY_DIAGRAM, ops)));
  return saveMemory({ project_id: at.project_id, kind: 'diagram', title: heading, body, ...by, ...(at.task_id ? { task_id: at.task_id } : {}) });
}

export const diagramCreate = define({
  name: 'diagram.create',
  effect: 'write',
  description: 'Make a diagram: a knowledge page of kind diagram, empty or filled by the operations of diagram.edit. With task_id the diagram belongs to that task: it is shown in the task and in its report.',
  input: z.object({ project_id: z.string(), title, task_id: z.string().optional(), ops: diagramOps.default([]) }),
  run: ({ project_id, title: heading, task_id, ops }, actor): MemoryEntry => {
    if (!getProject(project_id)) throw new CommandError('not_found', m().projectMissing);
    if (task_id && getTask(task_id)?.project_id !== project_id) throw new CommandError('not_found', m().taskNotFound);
    return makeDiagram({ project_id, task_id }, heading, ops, signed(actor));
  },
  touches: (_, made) => [{ kind: 'page', id: made.id, act: 'creates' }],
});

export const diagramsOfTask = define({
  name: 'diagram.ofTask',
  effect: 'read',
  description: 'The diagrams of a task: those made in it and those its description links to.',
  input: z.object({ task_id: z.string() }),
  run: ({ task_id }): MemoryEntry[] => {
    const task = getTask(task_id);
    if (!task) throw new CommandError('not_found', m().taskNotFound);
    const own = taskDiagrams(task.id);
    const linked = linkedPages(task.description).map((pageId) => getMemory(pageId)).filter((page): page is MemoryEntry => page?.kind === 'diagram' && page.project_id === task.project_id && page.task_id !== task.id);
    return [...own, ...linked];
  },
});

export const diagramEditShape = { id: z.string(), ops: diagramOps.min(1) };

export const diagramEdit = define({
  name: 'diagram.edit',
  effect: 'write',
  description: 'Change a diagram (a knowledge page of kind diagram) by operations over its items and links; the diagram is never rewritten whole. Operations apply in order and all or none. add: kind block (a state or a thing), note (a remark), group (a frame that holds items and other groups, up to four deep; use it for a parent state or for one of several things going on at the same time) or entry (the dot a path starts from; needs no title); title; optional id, tone, group, and for a block a shape. change: id; title, tone, shape, group (null clears the tone or the shape, or takes the item out of its group). Shapes of a block: ' + SHAPES.join(', ') + '; box is the plain one, diamond is a choice, cylinder is a store of data, slant is what comes in or goes out, text is words with no outline. remove: id; its links go with it and what was inside moves up. link: from, to; label, tone; a second link between the same two items replaces the first; an arrow that every item of a group shares is drawn once from the group. unlink: from, to. mark: n, text, items; a numbered finding told in one sentence, shown as a badge on its items and as a line of the legend. unmark: n. key: tone, text; says in the legend what a tone means on this diagram (null removes it). Tones: ' + TONES.join(', ') + '; keep bad for what breaks a rule and warn for what may. Label an arrow with what happens in the words of the person reading; put a condition in square brackets. Read the diagram first: its text lists every id.',
  input: z.object(diagramEditShape),
  run: ({ id: pageId, ops }, actor): MemoryEntry & { before: string } => { const page = diagramPage(pageId); return { ...changeDiagram(page, ops, signed(actor)), before: page.body }; },
  touches: ({ id }) => [{ kind: 'page', id, act: 'changes' }],
});

const MAX_COORDINATE = 100_000;
const MIN_SIDE = 16;
const MAX_SIDE = 4000;
const side = z.number().min(MIN_SIDE).max(MAX_SIDE).optional();
const place = z.object({ x: z.number().min(-MAX_COORDINATE).max(MAX_COORDINATE), y: z.number().min(-MAX_COORDINATE).max(MAX_COORDINATE), w: side, h: side });
const placesOf = (page: MemoryEntry) => readJson(page.layout, z.record(z.string(), place), {});

export const diagramArrange = define({
  name: 'diagram.arrange',
  effect: 'write',
  description: 'Set where items of a diagram stand on the canvas (places: item id to x and y, and w and h when a person sized the item by hand), or clear every place so the diagram lays itself out again (reset). Places are how people see the diagram; agents are never given them and the text of the diagram does not change.',
  input: z.object({ id: z.string(), places: z.record(id, place).default({}), reset: z.boolean().default(false) }),
  run: ({ id: pageId, places, reset }) => {
    const page = diagramPage(pageId);
    const known = new Set(parseDiagram(page.body).items.map((i) => i.id));
    const old = reset ? {} : placesOf(page);
    const merged = { ...old, ...Object.fromEntries(Object.entries(places).map(([item, at]) => [item, { ...old[item], ...at }])) };
    setPageData(page.id, { layout: JSON.stringify(Object.fromEntries(Object.entries(merged).filter(([item]) => known.has(item)))) });
    return { ok: true };
  },
});

export const diagramRestore = define({
  name: 'diagram.restore',
  effect: 'write',
  description: 'Put a diagram back to an earlier text and places of its own: undo and redo of a person at the canvas. seen is the text the caller has on screen; the command is refused when the diagram was changed since.',
  input: z.object({ id: z.string(), seen: z.string(), body: z.string(), places: z.record(id, place).default({}) }),
  run: ({ id: pageId, seen, body, places }, actor): MemoryEntry => {
    const page = diagramPage(pageId);
    if (page.body !== seen) throw new CommandError('conflict', m().diagramChangedSince);
    const saved = saveMemory({ id: page.id, project_id: page.project_id, kind: 'diagram', title: page.title, body: printDiagram(parseDiagram(body)), ...signed(actor) });
    setPageData(page.id, { layout: JSON.stringify(places) });
    return saved;
  },
});
