import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const STYLES = join(import.meta.dir, '../../web/src/styles');
const AT_REST = /\.blob|\.duck-|\.pupil|\.spark/;
const ENDLESS = /infinite|var\(--moves\)/;
const ATTENDED = /\[data-moment\]|\[data-lively\]|:hover/;

function animatedRules(): { file: string; selector: string }[] {
  return readdirSync(STYLES).filter((file) => file.endsWith('.css')).flatMap((file) => {
    const css = readFileSync(join(STYLES, file), 'utf8');
    return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , body]) => /(^|;)\s*animation\s*:/.test(body ?? '') && ENDLESS.test(body ?? ''))
      .map(([, selector]) => ({ file, selector: (selector ?? '').trim() }))
      .filter(({ selector }) => !selector.startsWith('@keyframes') && !/^(from|to|\d)/.test(selector));
  });
}

test('a duck or a status mark on screen moves only while someone attends to it', () => {
  const restless = animatedRules().filter(({ selector }) => AT_REST.test(selector) && !ATTENDED.test(selector));
  expect(restless).toEqual([]);
});

test('a duck that rests in place gets no idle moment, while another resting duck does', async () => {
  const { momentOf } = await import('../../web/src/platform/moments.js');
  const head = { item: 'head', busy: false, seen: true, still: true };
  const card = { item: 'card', busy: false, seen: true, still: false };
  expect(momentOf([head], null, 0)).toBeNull();
  expect(momentOf([head, card], null, 0)).toBe('card');
});
