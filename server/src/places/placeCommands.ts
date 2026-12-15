import { z } from 'zod';
import { listPlaces } from '../db.js';
import { define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { LOCAL_PLACE } from './local.js';

export const placeList = define({
  name: 'place.list', effect: 'read',
  description: 'The places where agents and DuckDock\'s own steps of a task run: this machine and the places a person added, each with its kind and its state from the last check. Secrets of a place are never shown.',
  input: z.object({}),
  run: () => [
    { id: LOCAL_PLACE, name: m().thisMachine, kind: LOCAL_PLACE, state: 'ok', checked: null, detail: null },
    ...listPlaces().map(({ id, name, kind, state, checked, detail }) => ({ id, name, kind, state, checked, detail })),
  ],
});
