import { theme } from './output.js';

const DUCK: [string, string][] = [
  ['      )/', ''],
  ['   .-"""-.', ''],
  ['  /     o \\', '=>'],
  [' |  \\___/  |', ''],
  ['  \\       /', ''],
  ["   `-...-'", ''],
  ['     " "', ''],
];
const NAME_ROW = 2;
const WIDTH = 16;
const TAGLINE = 'a control room for AI coding agents';

export const bannerFits = (argv: string[]) => process.stdout.isTTY === true && !argv.includes('--json') && (process.stdout.columns || Infinity) >= WIDTH + TAGLINE.length;

export function banner(version: string): string {
  const beside = [`${theme.heading('DuckDock')} ${theme.muted(version)}`, theme.muted(TAGLINE)];
  return DUCK.map(([body, bill], row) => `${theme.duck(body)}${theme.bill(bill)}${' '.repeat(WIDTH - body.length - bill.length)}${beside[row - NAME_ROW] ?? ''}`.trimEnd()).join('\n');
}
