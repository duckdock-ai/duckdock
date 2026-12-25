import { expect, test } from 'bun:test';
import { clearOfBars } from '../../web/src/shell/toastPlace.js';

const panel = { bottom: 800 };
const toast = { left: 300, right: 700, height: 44 };
const BASE = 20;
const GAP = 8;

test('a toast stays where it is when no action bar sits under it', () => {
  expect(clearOfBars(panel, toast, BASE, [], GAP)).toBe(BASE);
  expect(clearOfBars(panel, toast, BASE, [{ top: 100, bottom: 160, left: 0, right: 1000 }], GAP)).toBe(BASE);
  expect(clearOfBars(panel, toast, BASE, [{ top: 740, bottom: 790, left: 720, right: 900 }], GAP)).toBe(BASE);
});

test('a toast rises above an action bar it would cover, such as a draft\'s Save bar', () => {
  const saveBar = { top: 730, bottom: 790, left: 200, right: 900 };
  expect(clearOfBars(panel, toast, BASE, [saveBar], GAP)).toBe(panel.bottom - saveBar.top + GAP);
  const stacked = [saveBar, { top: 690, bottom: 728, left: 250, right: 800 }];
  expect(clearOfBars(panel, toast, BASE, stacked, GAP)).toBe(panel.bottom - 690 + GAP);
});
