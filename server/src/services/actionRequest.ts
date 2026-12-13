import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { filledPath, type ServiceAction } from './services.shared.js';

const SOLE = /^\{(\w+)\}$/;
const PLACE = /\{(\w+)\}/g;
const isHeld = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const kept = (value: unknown) => value !== undefined;

export const bodyTemplate = (body: string): unknown => readJson(body, z.unknown());

interface Kinds { numeric: string[]; json: string[] }
function leaf(text: string, values: Record<string, string>, kinds: Kinds): unknown {
  const sole = SOLE.exec(text)?.[1];
  if (sole === undefined) return text.replace(PLACE, (_, id: string) => values[id] ?? '');
  const value = values[sole] ?? '';
  if (!value) return undefined;
  if (kinds.json.includes(sole)) return readJson(value, z.unknown(), value);
  return kinds.numeric.includes(sole) && Number.isFinite(Number(value)) ? Number(value) : value;
}

function filledIn(node: unknown, values: Record<string, string>, kinds: Kinds): unknown {
  if (typeof node === 'string') return leaf(node, values, kinds);
  if (Array.isArray(node)) return node.map((item) => filledIn(item, values, kinds)).filter(kept);
  if (isHeld(node)) return Object.fromEntries(Object.entries(node).map(([key, item]): [string, unknown] => [key, filledIn(item, values, kinds)]).filter(([, item]) => kept(item)));
  return node;
}

export function actionRequest(action: ServiceAction, values: Record<string, string>): { path: string; body?: string } {
  const path = filledPath(action.path, values, action.fields.filter((f) => f.whole).map((f) => f.id));
  if (!action.body) return { path };
  const kinds = { numeric: action.fields.filter((f) => f.numeric).map((f) => f.id), json: action.fields.filter((f) => f.json).map((f) => f.id) };
  return { path, body: JSON.stringify(filledIn(bodyTemplate(action.body), values, kinds) ?? {}) };
}
