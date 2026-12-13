import { execFile } from 'node:child_process';

const SHELL_ANSWER_TIMEOUT_MS = 5_000;
const FALLBACK_SHELL = '/bin/sh';
const MARK = '__DUCKDOCK_PATH__';

export function loginShellPath(): Promise<string | undefined> {
  if (process.platform === 'win32') return Promise.resolve(process.env.PATH);
  const shell = process.env.SHELL ?? FALLBACK_SHELL;
  return new Promise((resolve) => {
    execFile(shell, ['-ilc', `printf '${MARK}%s${MARK}' "$PATH"`], { timeout: SHELL_ANSWER_TIMEOUT_MS, encoding: 'utf8' }, (error, stdout) => {
      const found = error ? undefined : stdout.split(MARK)[1];
      resolve(found || process.env.PATH);
    });
  });
}
