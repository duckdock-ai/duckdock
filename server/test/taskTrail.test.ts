import { expect, test } from 'bun:test';
import { arrived, NO_TRAIL } from '../src/shapes/trail.shared.js';

const follow = (trail: ReturnType<typeof arrived>, task: string) => arrived({ ...trail, followed: true }, task);

test('following links from task to task leaves a way back, and going back shortens it', () => {
  const deep = follow(follow(arrived(NO_TRAIL, 'a'), 'b'), 'c');
  expect(deep.before).toEqual(['a', 'b']);
  expect(arrived(deep, 'a')).toEqual({ before: [], shown: 'a', followed: false });
  expect(arrived(deep, 'b').before).toEqual(['a']);
});

test('opening a task from a list starts over', () => {
  const deep = follow(arrived(NO_TRAIL, 'a'), 'b');
  expect(arrived(deep, 'z').before).toEqual([]);
});
