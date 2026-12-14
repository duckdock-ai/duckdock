import { getTask, setTask } from '../db.js';
import { announce } from '../platform/lifecycle.js';
import { holdRepeatLimit } from '../settings/config.js';
import { fingerprintOf } from './systemProblems.js';

const HOLD = 'hold';
const ANY_NUMBER = /\d+/g;
const NUMBER_MARK = '<n>';

export const holdReason = (nodeId: string, text: string): string => fingerprintOf({ place: nodeId, failure: HOLD, error: text.replace(ANY_NUMBER, NUMBER_MARK) });

export function noteHold(taskId: string, nodeId: string, text: string): void {
  const task = getTask(taskId);
  if (!task) return;
  const reason = holdReason(nodeId, text);
  const repeats = task.hold_reason === reason ? task.hold_repeats + 1 : 1;
  setTask(taskId, { hold_reason: reason, hold_repeats: repeats }, false);
  if (repeats >= holdRepeatLimit()) announce('holdRepeated', { taskId, reason, repeats, text });
}

export const HOLDS_FORGOTTEN = { hold_reason: null, hold_repeats: 0 } as const;
