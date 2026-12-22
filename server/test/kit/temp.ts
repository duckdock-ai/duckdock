import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const scratch = (name: string): string => mkdtempSync(join(tmpdir(), `duckdock-${name}-`));
