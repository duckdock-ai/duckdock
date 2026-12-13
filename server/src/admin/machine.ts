import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { freemem, platform } from 'node:os';
import { KIB } from '../platform/units.js';

const DEFAULT_PAGE_BYTES = 4096;

export async function availableMemory(): Promise<number> {
  try {
    if (platform() === 'linux') {
      const kb = (await readFile('/proc/meminfo', 'utf8')).match(/^MemAvailable:\s+(\d+) kB/m)?.[1];
      if (kb) return Number(kb) * KIB;
    }
    if (platform() === 'darwin') {
      const out = await new Promise<string>((resolve, reject) => execFile('vm_stat', (err, stdout) => (err ? reject(err) : resolve(stdout))));
      const pageSize = Number(out.match(/page size of (\d+) bytes/)?.[1] ?? DEFAULT_PAGE_BYTES);
      const pages = (name: string) => Number(out.match(new RegExp(`^Pages ${name}:\\s+(\\d+)`, 'm'))?.[1] ?? 0);
      return (pages('free') + pages('inactive') + pages('speculative') + pages('purgeable')) * pageSize;
    }
  } catch { }
  return freemem();
}
