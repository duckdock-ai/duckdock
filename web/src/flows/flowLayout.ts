import { END, PASS, START, type Point } from '../platform/api';

export const STEP_WIDTH = 248;
export const STEP_HEIGHT = 132;
export const COLUMN = 340;
export const ROW = 200;
export const GRID = 20;
export const INPUT_TOP = 30;
export const MIN_ZOOM = 0.1;
const HALF = 2;

export interface LaidLine { source: string; target: string; on: string }

function columns(lines: LaidLine[]): Map<string, number> {
  const column = new Map<string, number>([[START, 0]]);
  const ordered = [...lines].sort((a, b) => Number(b.on === PASS) - Number(a.on === PASS));
  for (let wave = [START]; wave.length;) {
    const next: string[] = [];
    for (const id of wave) {
      for (const line of ordered) {
        if (line.source !== id || column.has(line.target)) continue;
        column.set(line.target, (column.get(id) ?? 0) + 1);
        next.push(line.target);
      }
    }
    wave = next;
  }
  return column;
}

export function layoutOf(ids: string[], lines: LaidLine[]): Record<string, Point> {
  const column = columns(lines);
  const deepest = Math.max(0, ...[...column].filter(([id]) => id !== END).map(([, at]) => at));
  column.set(END, deepest + 1);
  const stacks = new Map<number, string[]>();
  for (const [id, at] of column) stacks.set(at, [...(stacks.get(at) ?? []), id]);
  const places: Record<string, Point> = {};
  for (const [at, stack] of stacks) stack.forEach((id, i) => { places[id] = { x: at * COLUMN, y: Math.round((i - (stack.length - 1) / HALF) * ROW) }; });
  ids.filter((id) => !column.has(id)).forEach((id, i) => { places[id] = { x: (i + 1) * COLUMN, y: ROW * HALF }; });
  return places;
}
