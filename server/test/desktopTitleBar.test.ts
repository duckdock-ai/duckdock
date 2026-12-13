import { expect, test } from 'bun:test';
import { TITLE_STRIP_HEIGHT, titleBarOf } from '../../desktop/src/app/bridge.js';

test('every system reserves the same title strip at the top of the window', () => {
  expect(titleBarOf('win')).toMatchObject({ side: 'right', strip: TITLE_STRIP_HEIGHT });
  expect(titleBarOf('linux')).toMatchObject({ side: 'right', strip: TITLE_STRIP_HEIGHT });
  expect(titleBarOf('mac')).toMatchObject({ side: 'left', strip: TITLE_STRIP_HEIGHT });
});

test('in full screen the window controls are gone and so is the title strip', () => {
  for (const platform of ['win', 'linux', 'mac'] as const) expect(titleBarOf(platform, true)).toMatchObject({ inset: 0, strip: 0 });
});
