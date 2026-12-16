import type { UpdateState } from '../../../desktop/src/app/bridge.js';

export const UNQUARANTINE_COMMAND = 'xattr -dr com.apple.quarantine /Applications/DuckDock.app';

export interface UpdateOffer { version: string; step: 'download' | 'downloading' | 'restart'; percent: number | null; unquarantine: string | null }

export function updateOfferOf(state: UpdateState): UpdateOffer | null {
  switch (state.kind) {
    case 'available': return { version: state.version, step: 'download', percent: null, unquarantine: UNQUARANTINE_COMMAND };
    case 'downloading': return { version: state.version, step: 'downloading', percent: state.percent, unquarantine: null };
    case 'ready': return { version: state.version, step: 'restart', percent: null, unquarantine: null };
    default: return null;
  }
}
