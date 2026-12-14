import { z } from 'zod';
import { addEvidenceKind, EVIDENCE_STATUSES, evidenceKindByKey, evidenceKindList, evidenceOfTask, getProject, getTask, removeEvidenceKind, setEvidenceKind, type Task } from '../db.js';
import { CommandError, define, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { COMBINE, OPERATORS } from '../shapes/condition.shared.js';
import { withTask } from './stepText.js';
import { EVIDENCE_SOURCE, evidenceShown, recordEvidence, type EvidenceShown } from './evidence.js';

const KEY_CHARS = 40;
const NAME_CHARS = 60;
const STEP_CHARS = 80;
const DATA_CHARS = 20_000;
const keyShape = z.string().trim().regex(/^[a-z][a-z0-9_]*$/).max(KEY_CHARS);
const dataShape = z.record(z.string(), z.unknown());

export const taskEvidence = (task: Task): EvidenceShown[] => evidenceShown(task, (text) => withTask(text, task));
const checkShape = z.object({ left: z.string(), operator: z.enum(OPERATORS), right: z.string() });
const CHECKS_MAX = 12;

export const evidenceKinds = define({
  name: 'evidence.kinds',
  effect: 'read',
  description: 'List the kinds of evidence DuckDock keeps about tasks (review findings, the project check, the goals of the task, the risk of the change, and any a team added): the key used in conditions, the conditions under which a kind applies to a task, which data field counts open items, which data field is shown beside the result, and whether it is off.',
  input: z.object({}),
  run: () => evidenceKindList(),
});

export const evidenceKindSave = define({
  name: 'evidence.kind_save',
  effect: 'write',
  lead: 'draft',
  description: `Add a kind of evidence, or change one. A new kind needs a key (lower case, used in conditions as evidence.<key>) and a name. "applies" are conditions in the form of a condition step over the task's values, such as {{task.has.review}} equals yes (the route has a review step that runs) or {{task.criteria}} greater 0; no conditions means every task; "applies_combine" is all or any. "counts" names the data field that counts open items; "shows" names a data field shown beside the result. A kind DuckDock ships keeps its key and can only be renamed or turned off.`,
  input: z.object({
    id: z.string().optional(),
    key: keyShape.optional(),
    name: z.string().trim().max(NAME_CHARS).optional(),
    applies: z.array(checkShape).max(CHECKS_MAX).optional(),
    applies_combine: z.enum(COMBINE).optional(),
    counts: z.string().trim().max(KEY_CHARS).optional(),
    shows: z.string().trim().max(KEY_CHARS).optional(),
    position: z.number().int().min(0).optional(),
    off: z.boolean().optional(),
  }),
  run: (given) => {
    const { id, key, name, applies, off } = given;
    const defined = Object.fromEntries(Object.entries({ applies: applies && JSON.stringify(applies), applies_combine: given.applies_combine, counts: given.counts, shows: given.shows, position: given.position }).filter(([, value]) => value !== undefined));
    const own = { ...(name !== undefined ? { name } : {}), ...(off !== undefined ? { off: off ? 1 : 0 } : {}) };
    if (id) {
      const kind = evidenceKindList().find((one) => one.id === id);
      if (!kind) throw new CommandError('not_found', m().evidenceKindUnknown(id));
      if (key && key !== kind.key) throw new CommandError('invalid', m().evidenceKeyFixed);
      return setEvidenceKind(id, kind.shipped ? own : { ...defined, ...own });
    }
    if (!key || !name) throw new CommandError('invalid', m().evidenceKindNeeds);
    if (evidenceKindByKey(key)) throw new CommandError('conflict', m().evidenceKeyTaken(key));
    return addEvidenceKind({ key, name, shipped: '', applies: JSON.stringify(applies ?? []), applies_combine: given.applies_combine ?? 'all', counts: given.counts ?? '', shows: given.shows ?? '', position: given.position ?? evidenceKindList().length, off: off ? 1 : 0 });
  },
});

export const evidenceKindRemove = define({
  name: 'evidence.kind_remove',
  effect: 'destructive',
  description: 'Remove a kind of evidence a team added, with the records of that kind staying on their tasks. A kind DuckDock ships cannot be removed; turn it off instead.',
  input: z.object({ id: z.string() }),
  run: ({ id }) => {
    const kind = evidenceKindList().find((one) => one.id === id);
    if (!kind) throw new CommandError('not_found', m().evidenceKindUnknown(id));
    if (kind.shipped) throw new CommandError('conflict', m().evidenceKindShipped);
    removeEvidenceKind(id);
    return { ok: true };
  },
});

const sourceOf = (actor: Actor): string => {
  if (actor.kind === 'agent') return `agent:${actor.name}`;
  if (actor.kind === 'external') return `external:${actor.name}`;
  if (actor.kind === 'rule') return `rule:${actor.name}`;
  return EVIDENCE_SOURCE.person;
};

export const evidenceRecord = define({
  name: 'evidence.record',
  rules: 'free',
  effect: 'write',
  lead: 'never',
  description: 'Record evidence about a task: a result of a known kind (passed or failed) with its data, such as a scan, a test run or a sign-off. DuckDock binds it to the current state of the task\'s working copy, so a later change to the code makes it outdated. A task agent records only for its own task.',
  input: z.object({ task_id: z.string(), kind: keyShape, status: z.enum(EVIDENCE_STATUSES), data: dataShape.optional(), step: z.string().trim().max(STEP_CHARS).optional() }),
  run: async ({ task_id, kind, status, data, step }, actor) => {
    const task = getTask(task_id);
    const project = task && getProject(task.project_id);
    if (!task || !project) throw new CommandError('not_found', m().taskNotFound);
    if (actor.kind === 'agent' && actor.taskId !== task.id) throw new CommandError('forbidden', m().evidenceOwnTask);
    const known = evidenceKindByKey(kind);
    if (!known || known.off) throw new CommandError('invalid', m().evidenceKindUnknown(kind));
    const given = data ?? {};
    if (JSON.stringify(given).length > DATA_CHARS) throw new CommandError('invalid', m().evidenceDataLarge(DATA_CHARS));
    return recordEvidence({ task, project, kind, step: step ?? '', source: sourceOf(actor), status, data: given });
  },
});

export const evidenceOf = define({
  name: 'evidence.of',
  effect: 'read',
  description: 'Show the evidence of a task: for every kind that applies, whether it passed, failed, is outdated by a later change or is missing, with the commit it was taken on, and the records behind it, newest first.',
  input: z.object({ task_id: z.string() }),
  run: ({ task_id }) => {
    const task = getTask(task_id);
    if (!task) throw new CommandError('not_found', m().taskNotFound);
    const records = evidenceOfTask(task.id).map((row) => ({ ...row, data: readJson(row.data, dataShape, {}) }));
    return { kinds: taskEvidence(task), records };
  },
});
