import { SANDBOXED_NEEDS, type RuntimeNeed } from '../agents/adapters/types.js';
import { sandboxReady } from '../agents/adapters/duckdock/sandbox.js';
import { ensureWorktree } from '../platform/git.js';
import type { PlaceKind } from './place.js';

export const LOCAL_PLACE = 'local';
const nothingBefore = () => null;

export const localPlace: PlaceKind = {
  id: LOCAL_PLACE,
  usesHostFiles: true,
  sameMachine: true,
  meets: (need: RuntimeNeed) => !SANDBOXED_NEEDS.has(need) || sandboxReady(),
  open: async (place) => ({ place, prefix: nothingBefore, workspace: { prepare: ensureWorktree } }),
};
