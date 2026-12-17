import { z } from 'zod';
import { dropSnooze, getAsk, getMemory, getNotice, getPull, getTask, putSnooze, snoozesOf, unreadNotice, type SnoozeRow } from '../db.js';
import { announce } from '../platform/bus.js';
import { CommandError, define, type Touch } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { ownerOf } from './deliveries.js';
import { SNOOZE_KINDS, snoozeItem, snoozeParts, type SnoozeKind, type SnoozedShown } from './snooze.shared.js';

export const MAX_SNOOZE_MS = 2_592_000_000;
const FOR_ME_VIEW = 'mine';
const WAITS = new Set<SnoozeKind>(['task', 'pull']);

const which = {
  kind: z.enum(SNOOZE_KINDS).describe('task: a task in For me (id is the task id, wait its waiting kind from waiting_tasks); pull: a pull request that waits for you (id from pull.waiting, wait its kind); notice: a notice in the bell (its number); page: a knowledge page waiting for review; ask: a question of an agent outside a task'),
  id: z.string().min(1),
  wait: z.string().optional().describe('For a task or a pull request: the kind of waiting it is snoozed for. When it starts waiting for something else, it shows again at once.'),
};

function projectOf(kind: SnoozeKind, id: string): string {
  if (kind === 'task') {
    const task = getTask(id);
    if (!task) throw new CommandError('not_found', m().taskNotFound);
    return task.project_id;
  }
  if (kind !== 'notice') return '';
  const notice = getNotice(Number(id));
  if (!notice) throw new CommandError('not_found', m().snoozeNotFound);
  return notice.project_id;
}

const touchesOf = ({ kind, id }: { kind: SnoozeKind; id: string }): Touch[] => [kind === 'task' ? { kind: 'task', id, act: 'changes' } : { kind: 'view', id: FOR_ME_VIEW, act: 'changes' }];

export const attentionSnooze = define({
  name: 'attention.snooze',
  effect: 'write',
  description: 'Put something that waits for the person out of sight until a time: a task in For me, a pull request that waits for them, a notice in the bell, a knowledge page or a question. It comes back by itself at that time, a notice as unread; a task or pull request comes back at once when it starts waiting for something else. until is the time to come back, in milliseconds since 1970, at most thirty days ahead. Only the person it waits for stops seeing it; nothing changes for the task or anyone else.',
  input: z.object({ ...which, until: z.number().int() }),
  run: ({ kind, id, wait, until }, actor) => {
    const now = Date.now();
    if (until <= now || until > now + MAX_SNOOZE_MS) throw new CommandError('invalid', m().snoozeWhen);
    const project = projectOf(kind, id);
    const item = snoozeItem(id, wait);
    putSnooze({ person_id: ownerOf(actor), kind, item, project_id: project, until });
    if (kind === 'notice') unreadNotice(Number(id));
    announce({ type: 'snoozes' });
    announce({ type: 'notices' });
    return { kind, item, until };
  },
  touches: (input) => touchesOf(input),
});

export const attentionWake = define({
  name: 'attention.wake',
  effect: 'write',
  description: 'Bring back now something put away with attention.snooze, before its time.',
  input: z.object(which),
  run: ({ kind, id, wait }, actor) => {
    const woke = dropSnooze({ person_id: ownerOf(actor), kind, item: snoozeItem(id, wait) });
    if (woke) announce({ type: 'snoozes' });
    return { woke };
  },
  touches: (input) => touchesOf(input),
});

const TITLES: Record<SnoozeKind, (id: string) => string | undefined> = {
  task: (id) => getTask(id)?.title,
  pull: (id) => { const pull = getPull(id); return pull && `${pull.repo}#${pull.number} ${pull.title}`; },
  notice: (id) => getNotice(Number(id))?.title,
  page: (id) => getMemory(id)?.title,
  ask: (id) => getAsk(id)?.subject,
};

function shownSnooze(row: SnoozeRow): SnoozedShown[] {
  const kind = SNOOZE_KINDS.find((one) => one === row.kind);
  if (!kind) return [];
  const { id, wait } = WAITS.has(kind) ? snoozeParts(row.item) : { id: row.item, wait: '' };
  const title = TITLES[kind](id);
  return title === undefined ? [] : [{ kind, item: row.item, until: row.until, id, wait, title, project_id: row.project_id }];
}

export const attentionSnoozed = define({
  name: 'attention.snoozed',
  effect: 'read',
  description: 'What the person put away with attention.snooze and when each comes back.',
  input: z.object({}),
  run: (_input, actor): SnoozedShown[] => snoozesOf(ownerOf(actor), Date.now()).flatMap(shownSnooze),
});
