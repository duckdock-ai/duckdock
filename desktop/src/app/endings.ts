import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const LOGS_FOLDER = 'logs';
export const DESKTOP_LOG = 'desktop.log';
export const WINDOW_OPENED = 'window opened';
export const QUIT_ARGUMENT = '--quit';

export type DesktopLog = (line: string) => void;

export function desktopLog(home: string): DesktopLog {
  const folder = join(home, LOGS_FOLDER);
  const file = join(folder, DESKTOP_LOG);
  return (line) => {
    mkdirSync(folder, { recursive: true });
    appendFileSync(file, `${new Date().toISOString()} ${line}\n`);
  };
}

export const describeError = (error: unknown): string => (error instanceof Error ? error.stack ?? error.message : String(error));
