import { resolve } from 'node:path';
import { z } from 'zod';
import { BATTERY } from './battery/index.js';
import type { BatteryTask } from './battery/types.js';

const taskLike = z.custom<BatteryTask>((value) => z.object({ id: z.string(), entry: z.object({ kind: z.string() }), grade: z.custom<unknown>((g) => typeof g === 'function') }).safeParse(value).success);
const suiteModule = z.object({ suite: z.array(taskLike).min(1) });

export async function loadSuite(path: string | undefined): Promise<BatteryTask[]> {
  if (!path) return BATTERY;
  const loaded = suiteModule.safeParse(await import(resolve(path)));
  if (!loaded.success) throw new Error(`${path} must export suite: a list of eval tasks (${loaded.error.message})`);
  return loaded.data.suite;
}

export const taskIn = (suite: BatteryTask[], id: string): BatteryTask | undefined => suite.find((task) => task.id === id);
