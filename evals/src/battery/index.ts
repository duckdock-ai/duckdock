import { cronBug } from './cronBug.js';
import { cronShortcuts } from './cronShortcuts.js';
import { LEAD_SETUP } from './leadSetup.js';
import { research } from './research.js';
import { routing } from './routing.js';
import type { BatteryTask } from './types.js';
import { typo } from './typo.js';
import { webAddressTable } from './webAddressTable.js';

export const BATTERY: BatteryTask[] = [cronBug, cronShortcuts, research, webAddressTable, typo, routing, ...LEAD_SETUP];
