import type { BatteryTask } from '../battery/types.js';
import { LEAD_CASES } from './lead.js';
import { WORKER_CASES } from './worker.js';

export const suite: BatteryTask[] = [...LEAD_CASES, ...WORKER_CASES];
