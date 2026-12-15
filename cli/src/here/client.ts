import type { HereNow, TurnChange } from '../../../server/src/here/here.shared.js';
import { runCommand } from '../chat/client.js';

export interface Opening { folder: string; continue: boolean; runtime?: string; model?: string }
export const here = {
  open: (opening: Opening) => runCommand<HereNow>('here.open', { ...opening }),
  get: (id: string) => runCommand<HereNow>('here.get', { id }),
  send: (id: string, text: string, now: boolean) => runCommand<{ queued: boolean }>('here.send', { id, text, now }),
  stop: (id: string) => runCommand<{ stopped: boolean; returned: string[] }>('here.stop', { id }),
  answer: (askId: string, choice: string, note: string) => runCommand('ask.answer', { id: askId, choice, note }),
  set: (id: string, change: { mode?: string; runtime?: string; model?: string }) => runCommand<HereNow>('here.set', { id, ...change }),
  task: (id: string, text: string) => runCommand<{ id: string; title: string }>('here.task', { id, text }),
  check: (id: string) => runCommand<{ ok: boolean }>('here.check', { id }),
  review: (id: string) => runCommand('here.review', { id }),
  turnChanges: (id: string) => runCommand<TurnChange[]>('here.turn_changes', { id }),
  undo: (id: string) => runCommand<TurnChange[]>('here.undo', { id }),
};
