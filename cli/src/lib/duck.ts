import { colour } from './output.js';

const PIXELS = [
  '.....LL..L......',
  '.....LL.LL......',
  '.....L.LL.......',
  '.....LLL........',
  '....YYYYYYYYOOOO',
  '..YYYYYYYYYYOOOO',
  '.YYYYYYYYYYYOOO.',
  '.YYYYYYYYYYYYO..',
  'YYYYYYYYDDYYYY..',
  'YYYYYYYYDDYYYYY.',
  'YYDYYYYYYYYYYYY.',
  'YYDYYYYYYYYYYYY.',
  'YYDDYYYYYYYYYYY.',
  'YYDDYYYYYYYYYYY.',
  '.YYDDDYYYYYYYYY.',
  '.YYYDDDDYYYYYY..',
  '..YYYYYYYYYYY...',
  '....YYYYYYYY....',
  '.....L...L......',
  '...LLL...LLL....',
];
const INK: Record<string, number> = { Y: 221, O: 208, L: 246, D: 235 };
const HOLES = ['.', 'D'];
const UPPER = '▀';
const LOWER = '▄';
const WHOLE = '█';

export const DUCK_WIDTH = PIXELS[0]?.length ?? 0;

const fg = (ink: number) => `38;5;${ink}`;
const bg = (ink: number) => `48;5;${ink}`;
const sgr = (codes: string[], glyph: string) => `\u001b[${codes.join(';')}m${glyph}\u001b[0m`;

function painted(top: string, bottom: string): string {
  const up = INK[top];
  const down = INK[bottom];
  if (up === undefined && down === undefined) return ' ';
  if (up === undefined) return down === undefined ? ' ' : sgr([fg(down)], LOWER);
  if (down === undefined) return sgr([fg(up)], UPPER);
  return up === down ? sgr([fg(up)], WHOLE) : sgr([fg(up), bg(down)], UPPER);
}

function plain(top: string, bottom: string): string {
  const up = !HOLES.includes(top);
  const down = !HOLES.includes(bottom);
  if (up && down) return WHOLE;
  if (up) return UPPER;
  return down ? LOWER : ' ';
}

export function duckRows(inColour = colour): string[] {
  const rows: string[] = [];
  for (let y = 0; y < PIXELS.length; y += 2) {
    const top = PIXELS[y] ?? '';
    const bottom = PIXELS[y + 1] ?? '';
    rows.push([...top].map((pixel, x) => (inColour ? painted : plain)(pixel, bottom[x] ?? '.')).join(''));
  }
  return rows;
}
