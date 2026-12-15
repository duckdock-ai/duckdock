import { z } from 'zod';
import { deletePlace, getPlace, listPlaces, notePlaceChecked, savePlace, tasksWorkingOn } from '../db.js';
import { PLACE_IDLE_MINUTES } from '../db/schema/places.js';
import { CommandError, define, mayManage, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { LOCAL_PLACE } from './local.js';
import { placeFor, placeKindOf } from './places.js';

const MAX_NAME_CHARS = 60;
const MAX_IDLE_MINUTES = 1440;
const manage = (actor: Actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage); };
const shown = ({ id, name, kind, settings, lifetime, idle_minutes, state, checked, detail }: NonNullable<ReturnType<typeof getPlace>>) => ({ id, name, kind, settings: readJson(settings, z.unknown(), {}), lifetime, idle_minutes, state, checked, detail });

export const shownPlaces = () => [
  { id: LOCAL_PLACE, name: m().thisMachine, kind: LOCAL_PLACE, settings: {}, lifetime: 'task', idle_minutes: 0, state: 'ok', checked: null, detail: null },
  ...listPlaces().map(shown),
];

export const placeList = define({
  name: 'place.list', effect: 'read',
  description: 'The places where agents and DuckDock\'s own steps of a task run: this machine and the places a person added (a Docker container), each with its kind, its settings and its state from the last check. Secrets of a place are never shown.',
  input: z.object({}),
  run: () => shownPlaces(),
});

export const placeSave = define({
  name: 'place.save', effect: 'write', lead: 'draft',
  description: 'Add or change an execution place. kind docker: settings.image is the Docker image the agents of a task run in (it needs claude, codex, git and curl for the runtimes that use them), settings.network proxy (default: the container has no network but DuckDock\'s proxy of the project hosts) or open, settings.cpus, settings.memory_mb and settings.pids limit the container, settings.env_names names variables of the run passed in, settings.extra_mounts are absolute folders mounted read-only. One container is made per task and removed when the task is over. The model key never enters the container: the agent reaches the model through DuckDock. Changing a place makes it unchecked.',
  input: z.object({ id: z.string().optional(), name: z.string().trim().min(1).max(MAX_NAME_CHARS), kind: z.string(), settings: z.record(z.string(), z.unknown()).default({}), idle_minutes: z.number().int().min(1).max(MAX_IDLE_MINUTES).default(PLACE_IDLE_MINUTES) }),
  run: ({ id, name, kind, settings, idle_minutes }, actor) => {
    manage(actor);
    const schema = placeKindOf(kind)?.settings;
    if (!schema || kind === LOCAL_PLACE) throw new CommandError('invalid', m().placeKindNotForSave(kind));
    const parsed = schema.safeParse(settings);
    if (!parsed.success) throw new CommandError('invalid', m().placeSettingsWrong(name, parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')));
    return shown(savePlace({ id, name, kind, settings: JSON.stringify(parsed.data), lifetime: 'task', idle_minutes }));
  },
});

export const placeRemove = define({
  name: 'place.remove', effect: 'destructive',
  description: 'Remove an execution place. Refused while tasks work on it; tasks, agents, steps and projects that chose it go back to this machine.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => {
    manage(actor);
    const place = getPlace(id);
    if (!place) throw new CommandError('not_found', m().placeMissing(id));
    const working = tasksWorkingOn(id);
    if (working) throw new CommandError('conflict', m().placeInUse(place.name, working));
    deletePlace(id);
    return { ok: true };
  },
});

export const placeCheck = define({
  name: 'place.check', effect: 'write', rules: 'free',
  description: 'Check an execution place now: for Docker, that Docker answers, the image is there (pulled when missing), DuckDock\'s relay for the container is ready, and which of claude, codex, git and curl the image has. The result is kept as the place\'s state.',
  input: z.object({ id: z.string() }),
  run: async ({ id }) => {
    if (id !== LOCAL_PLACE && !getPlace(id)) throw new CommandError('not_found', m().placeMissing(id));
    const place = placeFor({ place_id: id, placed_on: null }, null, null, { place_id: null });
    const probe = placeKindOf(place.kind)?.probe;
    if (!probe) return { ok: true, lines: [] };
    try {
      const found = await probe(place);
      notePlaceChecked(id, { state: found.ok ? 'ok' : 'unreachable', detail: found.lines.join('\n') });
      return found;
    } catch (e) {
      const said = e instanceof Error ? e.message : String(e);
      notePlaceChecked(id, { state: 'unreachable', detail: said });
      return { ok: false, lines: [said] };
    }
  },
});
