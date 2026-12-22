import { cpus, loadavg, totalmem } from 'node:os';
import { z } from 'zod';
import { availableMemory } from '../platform/machine.js';
import { define } from '../platform/command.js';
import { queueChanged } from '../platform/lifecycle.js';
import { GIB, MIB } from '../platform/units.js';
import { machineSettings } from '../settings/config.js';

export const AGENT_MEMORY_BYTES = GIB;
export const MACHINE_SLOTS_MIN = 2;
export const MACHINE_SLOTS_MAX = 8;
export const MACHINE_RESERVE_BYTES = GIB;
export const DEFAULT_MEMORY_FLOOR = AGENT_MEMORY_BYTES + MACHINE_RESERVE_BYTES;
export const MEMORY_SAMPLE_MS = 5_000;
export const MEMORY_RECHECK_MS = 30_000;
const OWN_STEPS_PER_AGENT = 2;
const UNKNOWN_MEMORY_PLACES = 1;

export type MachineWork = 'agent' | 'dock';
export interface MachineTaken { agent: number; dock: number; checks: number }
export type MachineWait = 'slots' | 'checks' | 'memory' | 'unknown';
interface Sample { free: number; at: number }

let probe: () => Promise<number> = availableMemory;
let sample: Sample | null = null;
let sampling: Promise<void> | null = null;

export function measureMemoryWith(next: () => Promise<number>): void {
  probe = next;
  sample = null;
}

export function sampleMemory(): Promise<void> {
  sampling ??= probe()
    .catch(() => 0)
    .then((free) => {
      const first = sample === null;
      sample = { free, at: Date.now() };
      if (first) queueChanged();
    })
    .finally(() => { sampling = null; });
  return sampling;
}

function freeMemory(): number | null {
  if (!sample || Date.now() - sample.at > MEMORY_SAMPLE_MS) void sampleMemory();
  return sample && sample.free > 0 ? sample.free : null;
}

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
export const slotsByMemory = (total: number): number => clamp(Math.floor(total / AGENT_MEMORY_BYTES), MACHINE_SLOTS_MIN, MACHINE_SLOTS_MAX);

export interface Machine { slots: Record<MachineWork, number>; checks: number; free: number | null; floor: number }
export function machineNow(): Machine {
  const chosen = machineSettings();
  const total = totalmem();
  const agents = chosen.slots ?? slotsByMemory(total);
  const floor = chosen.floorMb === null ? DEFAULT_MEMORY_FLOOR : chosen.floorMb * MIB;
  return { slots: { agent: agents, dock: chosen.ownSteps ?? agents * OWN_STEPS_PER_AGENT }, checks: chosen.checks, free: freeMemory(), floor };
}

export interface MachineAsk { work: MachineWork; checks: boolean }
export function machineWait(machine: Machine, taken: MachineTaken, ask: MachineAsk): MachineWait | null {
  if (machine.free === null) return taken.agent + taken.dock + 1 > UNKNOWN_MEMORY_PLACES ? 'unknown' : null;
  if (taken[ask.work] + 1 > machine.slots[ask.work]) return 'slots';
  if (ask.checks && taken.checks + 1 > machine.checks) return 'checks';
  return machine.free < machine.floor ? 'memory' : null;
}

let load: { taken: MachineTaken; waitingForMemory: number } = { taken: { agent: 0, dock: 0, checks: 0 }, waitingForMemory: 0 };
export function noteMachineLoad(taken: MachineTaken, waitingForMemory: number): void {
  load = { taken: { ...taken }, waitingForMemory };
}

export const machineStatus = define({
  name: 'machine.status', effect: 'read',
  description: 'The load of the machine DuckDock runs on: load average, processors, total and free memory in bytes, how many agents may run at once on the machine and how many run now, how many check steps (the tests and builds DuckDock runs as its own steps) may run at once on the machine and how many run now, the free memory below which nothing new starts, and how many tasks wait for memory.',
  input: z.object({}),
  run: async () => {
    await sampleMemory();
    const machine = machineNow();
    const { taken, waitingForMemory } = load;
    return { load: loadavg()[0] ?? 0, cpus: cpus().length, mem_total: totalmem(), mem_free: machine.free ?? 0, machine_slots: machine.slots.agent, machine_taken: taken.agent, machine_checks: machine.checks, checks_taken: taken.checks, memory_floor: machine.floor, waiting_for_memory: waitingForMemory };
  },
});
