import { DUCK_WIDTH, LARGE_DUCK_WIDTH, duckRows, type DuckSize } from './duck.js';
import { theme } from './output.js';

const GAP = 3;
const NAME_ROW = 3;
const TAGLINE = 'a control room for AI coding agents';
const NAME = 'DuckDock';
export const WIDE_BANNER = 72;
const FACTS_ROOM = 48;
export const LARGE_BANNER = LARGE_DUCK_WIDTH + GAP + FACTS_ROOM;

export const bannerFits = (argv: string[]) => process.stdout.isTTY === true && !argv.includes('--json') && (process.stdout.columns || Infinity) >= DUCK_WIDTH + GAP + TAGLINE.length;

const beside = (lines: string[], from: number, size: DuckSize = 'small') => duckRows(undefined, size).map((row, at) => `${row}${' '.repeat(GAP)}${lines[at - from] ?? ''}`.trimEnd());

export function banner(version: string): string {
  return beside([`${theme.heading(NAME)} ${theme.muted(version)}`, theme.muted(TAGLINE)], NAME_ROW).join('\n');
}

export interface ChatFacts { version: string; project: string; place: string; model: string; waiting: string; hint: string }
const fit = (text: string, width: number) => (Bun.stringWidth(text) <= width ? text : `${[...text].slice(0, Math.max(0, width - 1)).join('')}…`);

export function chatBanner(facts: ChatFacts, width: number): string[] {
  const title = `${theme.heading(NAME)} ${theme.muted(facts.version)}`;
  if (width < WIDE_BANNER) {
    const room = width - 1;
    const head = `${NAME} ${facts.version}`;
    return [Bun.stringWidth(head) <= room ? title : fit(head, room), theme.heading(fit(facts.project, room)), fit(facts.model, room), fit(facts.waiting, room), theme.muted(fit(facts.hint, room))];
  }
  const size: DuckSize = width >= LARGE_BANNER ? 'large' : 'small';
  const room = width - (size === 'large' ? LARGE_DUCK_WIDTH : DUCK_WIDTH) - GAP - 1;
  const lines = [title, '', theme.heading(fit(facts.project, room)), theme.muted(fit(facts.place, room)), fit(facts.model, room), fit(facts.waiting, room), '', theme.muted(fit(facts.hint, room))];
  return beside(lines, Math.floor((duckRows(false, size).length - lines.length) / 2), size);
}
