import { CommandError } from '../platform/command.js';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { m } from '../platform/i18n.js';
import { openInBrowser, openerPage } from '../platform/opener.js';
import { OPEN_LINK_PATH } from '../platform/request.shared.js';
import { MINUTE_MS, SECOND_MS } from '../platform/units.js';

const PRESSES_PER_WINDOW = 5;
const PRESS_WINDOW_MINUTES = 10;
const PRESS_GAP_SECONDS = 10;
const PRESS_WINDOW_MS = PRESS_WINDOW_MINUTES * MINUTE_MS;
const PRESS_GAP_MS = PRESS_GAP_SECONDS * SECOND_MS;

let opener: (page: string) => boolean = openInBrowser;
export const useBrowserOpener = (open: (page: string) => boolean): void => { opener = open; };

let presses: number[] = [];
export const forgetPresses = (): void => { presses = []; };

export function openSignedIn(origin: string, makeLink: () => string, now = Date.now()): { opened: boolean } {
  presses = presses.filter((at) => at > now - PRESS_WINDOW_MS);
  const last = presses.at(-1);
  if (last !== undefined && now - last < PRESS_GAP_MS) throw new CommandError('conflict', m().openBrowserWait);
  if (presses.length >= PRESSES_PER_WINDOW) throw new CommandError('conflict', m().openBrowserTooMany);
  presses.push(now);
  return { opened: opener(openerPage(`${origin}${OPEN_LINK_PATH}${makeLink()}`, DUCKDOCK_HOME)) };
}
