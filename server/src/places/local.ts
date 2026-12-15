import { SANDBOXED_NEEDS, type RunsAt, type RuntimeNeed } from '../agents/adapters/types.js';
import { sandboxReady } from '../agents/adapters/duckdock/sandbox.js';
import { ensureWorktree } from '../platform/git.js';
import { modelProxyHere } from '../settings/config.js';
import type { Entered, PlaceKind } from './place.js';

export { LOCAL_PLACE } from '../db/schema/places.js';
import { LOCAL_PLACE } from '../db/schema/places.js';

export const HERE: RunsAt = { here: true, confines: false, through: (program) => program, reverse: async () => undefined, env: {} };
const entered: Entered = { at: HERE, env: {}, recreated: false, close: () => undefined };

export const localPlace: PlaceKind = {
  id: LOCAL_PLACE,
  usesHostFiles: true,
  sameMachine: true,
  confines: false,
  meets: (need: RuntimeNeed) => !SANDBOXED_NEEDS.has(need) || sandboxReady(),
  open: async (place) => ({ place, workspace: { prepare: ensureWorktree }, keepsKeysOut: modelProxyHere(), enter: async () => entered }),
  release: async () => undefined,
};
