import { z } from 'zod';
import { deleteTrigger, getAgent, getPipeline, getProject, getTrigger, listTriggers, noteTrigger, putTrigger, type Trigger } from '../db.js';
import { SHARED_ONLY, findConnection } from '../services/connectionOwner.js';
import { CommandError, define, forbiddenText, mayManage, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { announce } from '../platform/lifecycle.js';
import { taskCreate } from './taskCommands.js';
import { nextAfter, parseCron } from '../flows/cron.js';
import { withEvent } from '../flows/eventNews.js';
import { EVENT_POLL_MS, isEventTrigger, missingInput, polled, triggerEvent, triggerInputs } from '../flows/serviceEvents.js';
import { projectSettingsForm } from '../platform/settingPlaces.shared.js';

const MAX_NAME_CHARS = 60;
const MAX_TITLE_CHARS = 200;
const MAX_DESCRIPTION_CHARS = 20_000;
const MAX_SLEEP_MS = 3_600_000;

const reach = (id: string): Trigger => { const t = getTrigger(id); if (!t) throw new CommandError('not_found', m().triggerMissing); return t; };
const manage = (actor: Actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', forbiddenText()); };
const pollAt = (t: Trigger): number => (t.last_polled ?? 0) + EVENT_POLL_MS;
const dueAt = (t: Trigger): number | null => { if (isEventTrigger(t)) return pollAt(t); const schedule = parseCron(t.cron); return schedule ? nextAfter(schedule, Math.max(t.since, t.last_fired ?? 0)) : null; };
const nextOf = (t: Trigger): number | null => { if (isEventTrigger(t)) return t.enabled ? Math.max(Date.now(), pollAt(t)) : null; const schedule = parseCron(t.cron); return schedule && t.enabled ? nextAfter(schedule, Math.max(Date.now(), t.last_fired ?? 0)) : null; };
export const shownTrigger = ({ seen, inputs, ...t }: Trigger) => ({ ...t, inputs: triggerInputs({ inputs }), watching: seen !== null, enabled: t.enabled === 1, next: nextOf({ ...t, seen, inputs }) });

async function fire(t: Trigger, row: { key: string; row: Record<string, unknown> } | null = null): Promise<string> {
  const told = { project_id: t.project_id, title: withEvent(t.title, row?.row ?? null).slice(0, MAX_TITLE_CHARS) || t.name, description: withEvent(t.description, row?.row ?? null).slice(0, MAX_DESCRIPTION_CHARS), pipeline: t.pipeline_id, agent_id: t.agent_id, start: true };
  const task = await taskCreate.run(taskCreate.input.parse(told), { kind: 'external', name: m().triggerActor(t.name) });
  noteTrigger(t.id, { last_fired: Date.now(), last_task: task.id });
  if (row) announce('serviceEvent', { taskId: task.id, trigger: t.name, key: row.key });
  else announce('scheduleFired', { taskId: task.id, trigger: t.name });
  return task.id;
}

async function poll(t: Trigger): Promise<string[]> {
  noteTrigger(t.id, { last_polled: Date.now() }, false);
  const got = await polled(t);
  if ('problem' in got) { noteTrigger(t.id, { problem: got.problem }, got.problem !== t.problem); return []; }
  noteTrigger(t.id, { seen: JSON.stringify(got.seen), problem: '' }, t.problem !== '' || t.seen === null);
  const started: string[] = [];
  for (const one of got.fresh) started.push(await fire(t, one));
  return started;
}

const act = (t: Trigger): Promise<unknown> => (isEventTrigger(t) ? poll(t) : fire(t));

let timer: ReturnType<typeof setTimeout> | undefined;
export function watchTriggers(now = Date.now()): Promise<void> {
  clearTimeout(timer);
  const waiting: number[] = [];
  const acting: Promise<void>[] = [];
  for (const t of listTriggers().filter((one) => one.enabled === 1)) {
    const due = dueAt(t);
    if (due === null) continue;
    if (due <= now) acting.push(act(t).then(() => { if (isEventTrigger(t)) void watchTriggers(); }).catch((e: unknown) => console.error(`trigger ${t.id}: ${e instanceof Error ? e.message : String(e)}`)));
    else waiting.push(due);
  }
  const live = listTriggers().some((one) => one.enabled === 1);
  if (live) timer = setTimeout(() => { void watchTriggers(); }, Math.min(MAX_SLEEP_MS, Math.max(0, Math.min(...waiting, now + MAX_SLEEP_MS) - now)));
  timer?.unref();
  return Promise.all(acting).then(() => undefined);
}

function eventProblem(input: { connection: string; event: string; inputs: Record<string, string> }): void {
  if (!findConnection(input.connection, SHARED_ONLY)) throw new CommandError('not_found', m().connectionNotFound);
  const event = triggerEvent(input);
  if (!event) throw new CommandError('invalid', m().triggerNoEvent);
  const missing = missingInput(event, input.inputs);
  if (missing) throw new CommandError('invalid', m().triggerFieldMissing(missing));
}

export const triggerList = define({
  name: 'trigger.list',
  effect: 'read',
  description: 'The starts of a project, each creating and starting a task on its own: a schedule fires at the times of its cron line; a start by an event asks a connected service every minute and starts one task per new thing there (a new issue, a new message). Each says when it acts next and the problem of its last try.',
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }) => listTriggers().filter((t) => t.project_id === project_id).map(shownTrigger),
});

export const triggerSave = define({
  name: 'trigger.save',
  lead: 'draft',
  form: () => projectSettingsForm(['triggers']),
  effect: 'write',
  description: 'Make a start for a project, or change one by id. By an event of a connected service: give connection (its name), event (an id from the events of that service in service.list) and inputs (the fields of the event); the title and the description take {{event.path}} from the fields of what happened; the first check only remembers what is there, so nothing old starts a task. Or by schedule: at the times of the cron line (minute hour day month weekday, in the time of this machine) DuckDock creates a task with the given title and description and starts it on the given pipeline, or with the given agent alone (agent_id: an agent that changes no files keeps a weekly summary or a study away from the merge), or on the pipeline the project would choose. Only a person who manages DuckDock may: a schedule spends on its own.',
  input: z.object({
    id: z.string().optional(), project_id: z.string(), name: z.string().trim().min(1).max(MAX_NAME_CHARS),
    cron: z.string().trim().default(''), connection: z.string().trim().default(''), event: z.string().trim().default(''), inputs: z.record(z.string(), z.string()).default({}), title: z.string().trim().min(1).max(MAX_TITLE_CHARS), description: z.string().max(MAX_DESCRIPTION_CHARS).default(''),
    pipeline_id: z.string().nullish(), agent_id: z.string().nullish(), enabled: z.boolean().default(true),
  }),
  run: (input, actor) => {
    manage(actor);
    if (!getProject(input.project_id)) throw new CommandError('not_found', m().taskNeedsProjectAndTitle);
    if (input.event) eventProblem(input); else if (!parseCron(input.cron)) throw new CommandError('invalid', m().triggerBadCron(input.cron));
    if (input.pipeline_id && !getPipeline(input.pipeline_id)) throw new CommandError('not_found', m().triggerNoPipeline);
    if (input.agent_id && !getAgent(input.agent_id)) throw new CommandError('not_found', m().agentMissing);
    if (input.id && reach(input.id).project_id !== input.project_id) throw new CommandError('not_found', m().triggerMissing);
    const saved = putTrigger({ id: input.id, project_id: input.project_id, name: input.name, cron: input.event ? '' : input.cron.split(/\s+/).join(' '), connection: input.event ? input.connection : '', event: input.event, inputs: JSON.stringify(input.event ? input.inputs : {}), title: input.title, description: input.description, pipeline_id: input.pipeline_id ?? null, agent_id: input.agent_id ?? null, enabled: input.enabled ? 1 : 0 });
    void watchTriggers();
    return shownTrigger(reach(saved.id));
  },
});

export const triggerRemove = define({
  name: 'trigger.remove',
  effect: 'destructive',
  description: 'Delete a schedule. The tasks it already started stay.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => { manage(actor); deleteTrigger(reach(id).id); void watchTriggers(); return { ok: true }; },
});

export const triggerFire = define({
  name: 'trigger.fire',
  effect: 'write',
  description: 'Act now, without waiting: a schedule starts its task; a start by an event asks the service and starts a task for every new thing.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor) => {
    manage(actor);
    const t = reach(id);
    const started = isEventTrigger(t) ? await poll(t) : [await fire(t)];
    void watchTriggers();
    return { task_id: started.at(-1) ?? null, started: started.length, problem: getTrigger(id)?.problem ?? '' };
  },
});
