import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeAtExit } from './cleanup.js';

const SHORT_ROOT = '/tmp';

export const scratch = (name: string): string => mkdtempSync(join(tmpdir(), `duckdock-${name}-`));

export function shortScratch(name: string): string {
  const folder = realpathSync(mkdtempSync(join(SHORT_ROOT, `ddt-${name}-`)));
  removeAtExit(folder);
  return folder;
}
