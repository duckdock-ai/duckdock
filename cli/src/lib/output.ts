import { COMMAND, say } from './env.js';
export const EXIT = { ok: 0, failed: 1, incomplete: 2 } as const;

export class Expected extends Error {
  constructor(message: string, readonly hints: string[] = [], readonly type = 'cli_error') { super(message); }
}
export type Unreached = { kind: 'timeout'; waitedMs: number } | { kind: 'refused' } | { kind: 'other'; reason: string };
const SECOND_MS = 1000;
const unreachedText = (url: string, why: Unreached) => {
  if (why.kind === 'timeout') return `DuckDock at ${url} did not answer within ${why.waitedMs / SECOND_MS} s.`;
  if (why.kind === 'refused') return `Couldn't connect to DuckDock at ${url}: the connection was refused, nothing listens there.`;
  return `Couldn't connect to DuckDock at ${url}: ${why.reason}`;
};
const unreachedType = { timeout: 'server_timeout', refused: 'server_refused', other: 'server_transport_error' } as const;
export class Transport extends Expected {
  constructor(url: string, why: Unreached, hints: string[]) { super(unreachedText(url, why), hints, unreachedType[why.kind]); }
}

export const colour = process.stdout.isTTY && !process.env.NO_COLOR && !process.argv.includes('--no-color');
const GREEN = 32;
const YELLOW = 33;
const RED = 31;
const CYAN = 36;
const ITALIC = 3;
const UNDERLINE = 4;
const LAVENDER = '38;5;183';
const ORANGE = '38;5;215';
const paint = (code: number | string) => (text: string) => (colour ? `\u001b[${code}m${text}\u001b[0m` : text);
export const theme = { heading: paint(1), muted: paint(2), success: paint(GREEN), warn: paint(YELLOW), error: paint(RED), command: paint(CYAN), duck: paint(LAVENDER), bill: paint(ORANGE), italic: paint(ITALIC), underline: paint(UNDERLINE) };

export const wantsJson = (opts: { json?: boolean }) => opts.json === true;
export const printJson = (value: unknown) => console.log(JSON.stringify(value, null, 2));
export const label = (name: string, value: string) => console.log(`${theme.muted(`${name}:`)} ${value}`);
export const hint = (kind: 'Next' | 'Try' | 'Fix' | 'Docs', text: string) => console.log(`${theme.muted(`${kind}:`)} ${theme.command(text)}`);

export function table(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i] ?? 0)).join('  ').trimEnd();
  return [theme.heading(line(headers)), ...rows.map(line)].join('\n');
}

export function fail(e: unknown, json: boolean, debug: boolean): number {
  const message = e instanceof Error ? e.message : String(e);
  const expected = e instanceof Expected;
  if (json) { printJson({ ok: false, error: { type: expected ? e.type : 'cli_error', message } }); return EXIT.failed; }
  if (expected) {
    console.error(theme.error(message));
    for (const h of e.hints) console.error(`${theme.muted('Try:')} ${theme.command(h)}`);
    return EXIT.failed;
  }
  console.error(`[${COMMAND}] The command failed.\n[${COMMAND}] Reason: ${message}`);
  if (debug && e instanceof Error && e.stack) console.error(`[${COMMAND}] Stack:\n${e.stack}`);
  console.error(`[${COMMAND}] For help, run \`${say('doctor')}\``);
  return EXIT.failed;
}
