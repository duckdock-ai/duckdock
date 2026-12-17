import { join } from 'node:path';
import type { BatteryTask } from '../battery/types.js';
import { CASES_FILE, readCases } from './examples.js';

export const suite: BatteryTask[] = readCases(process.env[CASES_FILE] ?? join(import.meta.dirname, 'cases.json'));
