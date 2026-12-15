import { expect, test } from 'bun:test';
import { END, PASS, START, routeLayers } from '../src/shapes/pipeline.shared.js';

const line = (from: string, to: string, on = PASS) => ({ from, to, on });

test('a route names every step a task passes, side by side ones together', () => {
  const lines = [
    line(START, 'author'), line('author', 'check'),
    line('check', 'reviewer-1'), line('check', 'reviewer-2'), line('check', 'reviewer-3'),
    line('reviewer-1', 'remarks'), line('reviewer-2', 'remarks'), line('reviewer-3', 'remarks'),
    line('reviewer-1', 'author', 'changes'), line('remarks', 'decision'), line('decision', END),
  ];
  expect(routeLayers(lines)).toEqual([['author'], ['check'], ['reviewer-1', 'reviewer-2', 'reviewer-3'], ['remarks'], ['decision']]);
});

test('a loop back to an earlier step does not repeat it', () => {
  expect(routeLayers([line(START, 'a'), line('a', 'b'), line('b', 'a')])).toEqual([['a'], ['b']]);
});
