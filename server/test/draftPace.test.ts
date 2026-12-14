import { expect, test } from 'bun:test';
import { bandScroll, BAND_TOP, CHAR_MS, CLICK_DWELL_MS, FASTER, FIELD_DWELL_MS, fieldPlay, HIGHLIGHT_MS, paceFrom, TRAVEL_MS, TYPE_CAP_MS } from '../../web/src/platform/pace.js';

test('a short text is typed whole at reading pace, then the pointer dwells', () => {
  const play = fieldPlay('Docs Writer', 'normal');
  expect(play.typedChars).toBe('Docs Writer'.length);
  expect(play.charMs).toBe(CHAR_MS);
  expect(play.totalMs).toBe(TRAVEL_MS + HIGHLIGHT_MS + 'Docs Writer'.length * CHAR_MS + FIELD_DWELL_MS);
});

test('long text types its first two lines and never more than the cap, then fills the rest', () => {
  const prompt = ['You write the README.', 'Keep it short.', 'Never invent numbers.', 'Report what changed.'].join('\n');
  expect(fieldPlay(prompt, 'normal').typedChars).toBe('You write the README.\nKeep it short.'.length);
  const long = fieldPlay('x'.repeat(5000), 'normal');
  expect(long.typedChars * long.charMs).toBeLessThanOrEqual(TYPE_CAP_MS);
});

test('a toggle or a choice is a visible click with its own dwell, and slow doubles, faster halves', () => {
  expect(fieldPlay(true, 'normal')).toMatchObject({ typedChars: 0, dwellMs: CLICK_DWELL_MS });
  expect(fieldPlay(true, 'slow').dwellMs).toBe(CLICK_DWELL_MS * 2);
  expect(fieldPlay(true, 'normal', FASTER).dwellMs).toBe(CLICK_DWELL_MS / FASTER);
});

test('reduced motion and the instant choice fill at once', () => {
  expect(paceFrom('slow', true)).toBe('instant');
  expect(paceFrom('slow', false)).toBe('slow');
  expect(paceFrom('nonsense', false)).toBe('normal');
  expect(fieldPlay('anything', 'instant').totalMs).toBe(0);
});

const VIEW = { top: 100, height: 600, scrollTop: 400, covered: 0 };
test('a field below the band scrolls up to a third of the container, one inside stays, one under the sticky header comes out', () => {
  expect(bandScroll(VIEW, { top: 650, height: 40 })).toBe(400 + 650 - (100 + 600 * BAND_TOP));
  expect(bandScroll(VIEW, { top: 250, height: 40 })).toBeNull();
  expect(bandScroll(VIEW, { top: 40, height: 40 })).toBe(400 + 40 - (100 + 600 * BAND_TOP));
  const pinned = { ...VIEW, covered: 260 };
  expect(bandScroll(pinned, { top: 200, height: 40 })).toBe(400 + 200 - (100 + 260));
  expect(bandScroll({ ...VIEW, scrollTop: 0 }, { top: 120, height: 40 })).toBeNull();
});
