import { cronBug } from './cronBug.js';
import { cronShortcuts } from './cronShortcuts.js';
import { research } from './research.js';
import { routing } from './routing.js';
import type { BatteryTask } from './types.js';
import { typo } from './typo.js';
import { webAddressTable } from './webAddressTable.js';

export const BATTERY: BatteryTask[] = [cronBug, cronShortcuts, research, webAddressTable, typo, routing];

export const taskById = (id: string): BatteryTask | undefined => BATTERY.find((task) => task.id === id);
