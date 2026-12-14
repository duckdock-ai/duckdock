import { z } from 'zod';
import { readJson } from '../../../platform/stored.js';
import type { LoopTool } from './loop.js';

const UNPARSED = 'duckdock_unparsed_arguments';
const MAX_DEPTH = 6;
const SUFFIX_PASSES = 2;
const TOOL_SUFFIXES = ['_tool', '-tool', 'tool'];
const NAME_STOPS = ['"', "'", '<', '>'];
const MAX_SUGGESTION_DISTANCE = 3;

type Schema = Record<string, unknown>;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export const unparsedInput = (raw: string): Record<string, unknown> => ({ [UNPARSED]: raw });
export function unparsedOf(input: Record<string, unknown>): string | null {
  const raw = input[UNPARSED];
  return typeof raw === 'string' && Object.keys(input).length === 1 ? raw : null;
}
export const rawArguments = (input: Record<string, unknown>): string => unparsedOf(input) ?? JSON.stringify(input);
export const unparsedAnswer = (name: string, raw: string): string =>
  `The arguments of "${name}" were not valid JSON, so the tool did not run. They were:\n${raw}\nSend the call again with the arguments as one JSON object.`;

const normal = (s: string) => s.toLowerCase().replaceAll('-', '_').replaceAll(' ', '_');
const snake = (s: string) => s.replace(/(?<!^)(?=[A-Z])/g, '_').toLowerCase();
const withoutSuffix = (s: string): string | null => {
  const suffix = TOOL_SUFFIXES.find((one) => s.toLowerCase().endsWith(one));
  return suffix ? s.slice(0, -suffix.length).replace(/[_-]+$/, '') : null;
};

function spellings(name: string): Set<string> {
  const found = new Set([name, name.toLowerCase(), normal(name), snake(name)]);
  for (let pass = 0; pass < SUFFIX_PASSES; pass += 1) {
    for (const one of [...found]) {
      const bare = withoutSuffix(one);
      if (bare) for (const next of [bare, normal(bare), snake(bare)]) found.add(next);
    }
  }
  return found;
}

const trimmedName = (name: string): string => {
  const at = Math.min(...NAME_STOPS.map((stop) => name.indexOf(stop)).filter((i) => i > 0));
  return Number.isFinite(at) ? name.slice(0, at) : name;
};

export function toolNameFor(name: string, names: string[]): string | null {
  if (names.includes(name)) return name;
  const wanted = [...spellings(trimmedName(name))].map(normal);
  const found = names.filter((known) => wanted.includes(normal(known)) || wanted.includes(snake(known)));
  return found.length === 1 ? (found[0] ?? null) : null;
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const [i, ca] of [...a].entries()) {
    const next = [i + 1];
    for (const [j, cb] of [...b].entries()) next.push(Math.min((row[j + 1] ?? 0) + 1, (next[j] ?? 0) + 1, (row[j] ?? 0) + (ca === cb ? 0 : 1)));
    row = next;
  }
  return row[b.length] ?? 0;
}

export function closestToolName(name: string, names: string[]): string | null {
  const wanted = normal(name);
  const scored = names.map((known) => ({ known, d: normal(known).includes(wanted) || wanted.includes(normal(known)) ? 0 : distance(wanted, normal(known)) }));
  const best = scored.filter((s) => s.d <= MAX_SUGGESTION_DISTANCE).sort((a, b) => a.d - b.d)[0];
  return best?.known ?? null;
}

const parsedJson = (text: string): unknown => readJson(text, z.unknown());

const typesOf = (schema: Schema): string[] => (Array.isArray(schema.type) ? schema.type.filter((t): t is string => typeof t === 'string') : typeof schema.type === 'string' ? [schema.type] : []);

function scalar(value: string, types: string[]): unknown {
  const trimmed = value.trim();
  if ((types.includes('integer') || types.includes('number')) && trimmed !== '') {
    const n = Number(trimmed);
    if (Number.isFinite(n) && (types.includes('number') || Number.isSafeInteger(n))) return n;
  }
  if (types.includes('boolean') && (trimmed === 'true' || trimmed === 'false')) return trimmed === 'true';
  if (types.includes('object') || types.includes('array')) {
    const parsed = parsedJson(trimmed);
    if ((types.includes('object') && isRecord(parsed)) || (types.includes('array') && Array.isArray(parsed))) return parsed;
  }
  return value;
}

function coerced(value: unknown, schema: Schema, depth: number): unknown {
  if (depth > MAX_DEPTH) return value;
  const types = typesOf(schema);
  if (types.includes('string') && typeof value === 'string') return value;
  const shaped = typeof value === 'string' ? scalar(value, types) : value;
  if (isRecord(shaped) && isRecord(schema.properties)) return coercedFields(shaped, schema.properties, depth);
  if (Array.isArray(shaped) && isRecord(schema.items)) {
    const items = schema.items;
    return shaped.map((item) => coerced(item, items, depth + 1));
  }
  return shaped;
}

function coercedFields(value: Record<string, unknown>, properties: Record<string, unknown>, depth: number): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).map(([key, field]) => {
    const schema = properties[key];
    return [key, isRecord(schema) ? coerced(field, schema, depth + 1) : field];
  }));
}

export function argumentsOf(raw: string, schema: Schema): Record<string, unknown> {
  if (!raw.trim()) return {};
  const once = parsedJson(raw);
  const parsed = typeof once === 'string' ? parsedJson(once) : once;
  if (!isRecord(parsed)) return unparsedInput(raw);
  const shaped = coerced(parsed, schema, 0);
  return isRecord(shaped) ? shaped : parsed;
}

export const repairedInput = (input: Record<string, unknown>, schema: Schema): Record<string, unknown> => {
  if (unparsedOf(input) !== null) return input;
  const shaped = coerced(input, schema, 0);
  return isRecord(shaped) ? shaped : input;
};

function noSuchTool(name: string, names: string[]): string {
  const near = closestToolName(name, names);
  return `No tool named "${name}" is available.${near ? ` Did you mean "${near}"?` : ''} Use one of: ${names.join(', ')}.`;
}

export type CheckedCall = { ok: true; tool: LoopTool; parsed: Record<string, unknown> } | { ok: false; answer: string };
export function checkedCall(call: { name: string; input: Record<string, unknown> }, tools: Map<string, LoopTool>): CheckedCall {
  const tool = tools.get(call.name);
  if (!tool) return { ok: false, answer: noSuchTool(call.name, [...tools.keys()]) };
  const unparsed = unparsedOf(call.input);
  if (unparsed !== null) return { ok: false, answer: unparsedAnswer(call.name, unparsed) };
  const parsed = tool.input.safeParse(call.input);
  if (!parsed.success) return { ok: false, answer: `Invalid arguments for tool "${call.name}":\n${z.prettifyError(parsed.error)}\nArguments provided: ${JSON.stringify(call.input)}\nFix the arguments and call the tool again.` };
  return { ok: true, tool, parsed: parsed.data };
}
