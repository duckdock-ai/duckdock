import { parseKeys, type Key } from './keys.js';

export interface Keyed { key(key: Key): Promise<void>; fail(e: unknown): void; close(): void }

export function inTerminal<S extends Keyed>(make: (leave: () => void) => S): S {
  const { stdin } = process;
  let session: S | undefined;
  const leave = (code = 0) => { session?.close(); if (stdin.isTTY) stdin.setRawMode(false); stdin.pause(); process.exit(code); };
  const made = make(() => leave());
  session = made;
  for (const signal of ['SIGTERM', 'SIGHUP'] as const) process.on(signal, () => leave());
  process.on('uncaughtException', (e) => { session?.close(); console.error(e); process.exit(1); });
  stdin.setRawMode(true);
  stdin.setEncoding('utf8');
  let pasting: string | null = null;
  let working = Promise.resolve();
  stdin.on('data', (chunk: string) => {
    const parsed = parseKeys(chunk, pasting);
    pasting = parsed.pasting;
    working = working.then(async () => { for (const key of parsed.keys) await made.key(key); }).catch((e) => made.fail(e));
  });
  return made;
}
