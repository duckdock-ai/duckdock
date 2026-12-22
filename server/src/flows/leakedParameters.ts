import { z } from 'zod';
import { readJson } from '../platform/stored.js';

const OPENING = /(?:<\/[\w:]+>\s*)?<(?:\w+:)?parameter name="([\w-]+)">/g;
const TRAILING_TAGS = /(?:\s*<\/[\w:]+>)+\s*$/;

type Properties = Record<string, unknown>;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const stringField = (schema: unknown): boolean => isRecord(schema) && schema.type === 'string';

function valueOf(raw: string, schema: unknown): unknown {
  const text = raw.replace(TRAILING_TAGS, '').trim();
  return stringField(schema) ? text : readJson(text, z.unknown(), text);
}

interface Leak { kept: string; found: [string, unknown][] }
function leakIn(text: string, properties: Properties): Leak | null {
  const opened = [...text.matchAll(OPENING)].filter((one) => one[1] !== undefined && one[1] in properties);
  const first = opened[0];
  if (!first) return null;
  const found = opened.map((one, at): [string, unknown] => {
    const name = one[1] ?? '';
    const end = opened[at + 1]?.index ?? text.length;
    return [name, valueOf(text.slice(one.index + one[0].length, end), properties[name])];
  });
  return { kept: text.slice(0, first.index).replace(TRAILING_TAGS, '').trimEnd(), found };
}

export function withLeakedParameters(args: Record<string, unknown>, properties: Properties): Record<string, unknown> {
  const out: Record<string, unknown> = { ...args };
  for (const [key, value] of Object.entries(args)) {
    const leak = typeof value === 'string' ? leakIn(value, properties) : null;
    if (!leak) continue;
    out[key] = leak.kept;
    for (const [name, found] of leak.found) if (args[name] === undefined) out[name] = found;
  }
  return out;
}
