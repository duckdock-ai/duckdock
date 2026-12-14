import { HIDDEN_KEY, KEY_SHAPES, NAMED_SECRETS, type NamedSecret } from './secretShapes.shared.js';

const MIN_RANDOM_BITS_PER_CHAR = 3;
const HEX = /^[0-9a-f]+$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PATH = /^(?:\/|\.{1,2}\/|~\/)/;
const LETTER = /[A-Za-z]/;
const DIGIT = /\d/;

const everywhere = (pattern: RegExp) => new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
const SHAPES = KEY_SHAPES.map((shape) => everywhere(shape.pattern));
const NAMED = NAMED_SECRETS.map((named) => ({ ...named, pattern: everywhere(named.pattern) }));

function bitsPerChar(value: string): number {
  const counts = new Map<string, number>();
  for (const char of value) counts.set(char, (counts.get(char) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) bits -= (count / value.length) * Math.log2(count / value.length);
  return bits;
}

export const looksRandom = (value: string): boolean =>
  !HEX.test(value) && !UUID.test(value) && !PATH.test(value) && LETTER.test(value) && DIGIT.test(value) && bitsPerChar(value) >= MIN_RANDOM_BITS_PER_CHAR;

function hideNamed(text: string, named: NamedSecret): string {
  let out = '';
  let at = 0;
  for (const found of text.matchAll(named.pattern)) {
    const secret = found.groups?.secret ?? '';
    if (named.random && !looksRandom(secret)) continue;
    out += `${text.slice(at, found.index)}${found.groups?.before ?? ''}${HIDDEN_KEY}`;
    at = found.index + found[0].length;
  }
  return out + text.slice(at);
}

export function redacted(text: string): string {
  if (!text) return text;
  const shaped = SHAPES.reduce((out, shape) => out.replace(shape, HIDDEN_KEY), text);
  return NAMED.reduce(hideNamed, shaped);
}
