import { expect, test } from 'bun:test';
import { FEED_PAGE, feedStart, feedGrown } from '../../web/src/platform/feedWindow.js';

test('a long feed draws only its last page at first', () => {
  expect(feedStart(400, FEED_PAGE, -1)).toBe(400 - FEED_PAGE);
});

test('a short feed is drawn whole', () => {
  expect(feedStart(12, FEED_PAGE, -1)).toBe(0);
});

test('a line the person was sent to is drawn even when it is older than the last page', () => {
  expect(feedStart(400, FEED_PAGE, 30)).toBe(30);
  expect(feedStart(400, FEED_PAGE, 390)).toBe(400 - FEED_PAGE);
});

test('scrolling to the top draws one more page, never past the start', () => {
  expect(feedGrown(FEED_PAGE, 400)).toBe(FEED_PAGE * 2);
  expect(feedGrown(390, 400)).toBe(400);
});
