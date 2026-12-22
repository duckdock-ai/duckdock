import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fakeModel } from './kit/model.js';

const TESTS = import.meta.dirname;
const SERVES = /Bun\.serve\(\{/g;
const OPTIONS_END = /\bfetch\b/;

function serversWithoutAddress(): string[] {
  return readdirSync(TESTS).filter((name) => name.endsWith('.ts')).flatMap((name) => {
    const text = readFileSync(join(TESTS, name), 'utf8');
    return [...text.matchAll(SERVES)].filter((found) => {
      const rest = text.slice(found.index);
      const options = rest.slice(0, rest.search(OPTIONS_END));
      return !options.includes('hostname');
    }).map(() => name);
  });
}

test('every server a test starts listens on the loopback address its requests go to', () => {
  expect(serversWithoutAddress()).toEqual([]);
});

test('no other server can listen on the address a fake model hands out and take its requests', () => {
  const model = fakeModel([]);
  const { hostname, port } = new URL(model.url);
  try {
    expect(() => Bun.serve({ hostname, port: Number(port), fetch: () => new Response('someone else') }).stop(true)).toThrow();
  } finally {
    model.stop();
  }
});
