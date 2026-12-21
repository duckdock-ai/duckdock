import { expect, test } from 'bun:test';
import { meminfoBytes, nvidiaSmiGpus, vmStatBytes, windowsAdapters } from '../src/platform/machine.js';
import { KIB, MIB } from '../src/platform/units.js';

const TOTAL_KB = 65_843_212;
const AVAILABLE_KB = 41_002_100;
const FREE_KB = 1_204_000;
const PAGE = 16_384;
const FREE_PAGES = 100;
const INACTIVE_PAGES = 200;
const SPECULATIVE_PAGES = 30;
const PURGEABLE_PAGES = 7;
const CARD_MIB = 24_564;
const CARD_FREE_MIB = 23_008;
const SECOND_MIB = 8192;
const ADAPTER_BYTES = 536_870_912;

test('Linux memory is read from MemAvailable, falls back to MemFree and treats zero as a value', () => {
  expect(meminfoBytes(`MemTotal:       ${TOTAL_KB} kB\nMemFree:        ${FREE_KB} kB\nMemAvailable:   ${AVAILABLE_KB} kB\n`)).toEqual({ total: TOTAL_KB * KIB, available: AVAILABLE_KB * KIB });
  expect(meminfoBytes(`MemTotal:       ${TOTAL_KB} kB\nMemFree:        ${FREE_KB} kB\n`)).toEqual({ total: TOTAL_KB * KIB, available: FREE_KB * KIB });
  expect(meminfoBytes(`MemTotal:       ${TOTAL_KB} kB\nMemFree:        ${FREE_KB} kB\nMemAvailable:   0 kB\n`)).toEqual({ total: TOTAL_KB * KIB, available: 0 });
  expect(meminfoBytes('garbage')).toBeNull();
});

test('macOS free memory counts the pages the system gives back on demand', () => {
  const text = `Mach Virtual Memory Statistics: (page size of ${PAGE} bytes)\nPages free:                               ${FREE_PAGES}.\nPages active:                             9999.\nPages inactive:                           ${INACTIVE_PAGES}.\nPages speculative:                        ${SPECULATIVE_PAGES}.\nPages purgeable:                          ${PURGEABLE_PAGES}.\n`;
  expect(vmStatBytes(text)).toBe((FREE_PAGES + INACTIVE_PAGES + SPECULATIVE_PAGES + PURGEABLE_PAGES) * PAGE);
});

test('nvidia-smi lists every card with its memory, including names with commas cut at the name column', () => {
  const gpus = nvidiaSmiGpus(`${CARD_MIB}, ${CARD_FREE_MIB}, NVIDIA GeForce RTX 4090, 0x268410DE\n${SECOND_MIB}, [N/A], NVIDIA RTX A2000, 0x2531\n\n`);
  expect(gpus).toEqual([
    { vendor: 'nvidia', name: 'NVIDIA GeForce RTX 4090', memory_bytes: CARD_MIB * MIB, free_bytes: CARD_FREE_MIB * MIB },
    { vendor: 'nvidia', name: 'NVIDIA RTX A2000', memory_bytes: SECOND_MIB * MIB, free_bytes: null },
  ]);
  expect(nvidiaSmiGpus('NVIDIA-SMI has failed because it could not communicate with the NVIDIA driver.')).toEqual([]);
});

test('Windows display adapters carry their vendor from the device id', () => {
  const text = `PCI\\VEN_8086&DEV_7D55&SUBSYS_0000|${ADAPTER_BYTES}|Intel(R) Arc(TM) Graphics\nPCI\\VEN_10DE&DEV_2684|4293918720|NVIDIA GeForce RTX 4090\nROOT\\BasicDisplay\\0000||Microsoft Basic Display Adapter\n`;
  expect(windowsAdapters(text)).toEqual([
    { vendor: 'intel', name: 'Intel(R) Arc(TM) Graphics', memory_bytes: ADAPTER_BYTES, free_bytes: null },
    { vendor: 'nvidia', name: 'NVIDIA GeForce RTX 4090', memory_bytes: 4_293_918_720, free_bytes: null },
  ]);
});
