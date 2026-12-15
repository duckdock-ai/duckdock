import { afterEach, expect, test } from 'bun:test';
import { readFileSync, statSync } from 'node:fs';
import { forgetPresses, openSignedIn, useBrowserOpener } from '../src/people/openBrowser.js';

const ORIGIN = 'http://127.0.0.1:4962';
const LINK = 'one-time-code';
const OWNER_ONLY = 0o600;
const PERMISSION_BITS = 0o777;
const PRESSES = 5;
const GAP_MS = 10_000;
const makeLink = () => LINK;

function openedPages(answer = true): string[] {
  const pages: string[] = [];
  useBrowserOpener((page) => { pages.push(page); return answer; });
  return pages;
}

afterEach(() => forgetPresses());

test('the button opens the default browser at a one-time link through a private page, and the caller never gets the link', () => {
  const pages = openedPages();
  const said = openSignedIn(ORIGIN, makeLink);
  expect(said).toEqual({ opened: true });
  expect(JSON.stringify(said)).not.toContain(LINK);
  const page = pages[0] ?? '';
  expect(statSync(page).mode & PERMISSION_BITS).toBe(OWNER_ONLY);
  expect(readFileSync(page, 'utf8')).toContain(`${ORIGIN}/open/${LINK}`);
});

test('a machine without a desktop says it could not open a browser', () => {
  openedPages(false);
  expect(openSignedIn(ORIGIN, makeLink)).toEqual({ opened: false });
});

test('presses close together are refused', () => {
  openedPages();
  const now = Date.now();
  openSignedIn(ORIGIN, makeLink, now);
  expect(() => openSignedIn(ORIGIN, makeLink, now + 1)).toThrow();
  expect(openSignedIn(ORIGIN, makeLink, now + GAP_MS).opened).toBe(true);
});

test('only a few presses are allowed in ten minutes', () => {
  const pages = openedPages();
  const now = Date.now();
  for (let i = 0; i < PRESSES; i += 1) openSignedIn(ORIGIN, makeLink, now + i * GAP_MS);
  expect(() => openSignedIn(ORIGIN, makeLink, now + PRESSES * GAP_MS)).toThrow();
  expect(pages.length).toBe(PRESSES);
});
