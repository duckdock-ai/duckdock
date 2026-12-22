import { appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const REMOVE_ALSO_FILE = 'remove-also';

const fileRoot = (): string => dirname(process.env.DUCKDOCK_HOME ?? '');

export const removeAtExit = (path: string): void => { appendFileSync(join(fileRoot(), REMOVE_ALSO_FILE), `${path}\n`); };
