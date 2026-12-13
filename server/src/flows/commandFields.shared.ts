import type { ActionField } from '../services/services.shared.js';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
interface Property { type?: string; description?: string; enum?: unknown[] }
function propertyOf(value: unknown): Property {
  if (!isRecord(value)) return {};
  return { ...(isText(value.type) ? { type: value.type } : {}), ...(isText(value.description) ? { description: value.description } : {}), ...(Array.isArray(value.enum) ? { enum: value.enum } : {}) };
}
const TRUTH = ['true', 'false'];
const NUMBERS = ['number', 'integer'];

const choicesOf = (values: string[]) => values.map((value) => ({ value, words: { en: value } }));

export function commandFields(schema: unknown): ActionField[] {
  if (!isRecord(schema) || !isRecord(schema.properties)) return [];
  const required = new Set(Array.isArray(schema.required) ? schema.required.filter(isText) : []);
  return Object.entries(schema.properties).map(([id, held]): ActionField => {
    const one = propertyOf(held);
    const base = { id, words: { en: { label: id, ...(one.description ? { hint: one.description } : {}) } }, ...(required.has(id) ? { required: true } : {}) };
    const named = one.enum?.filter(isText) ?? [];
    if (one.enum && named.length === one.enum.length) return { ...base, choices: choicesOf(named) };
    if (one.type === 'boolean') return { ...base, json: true, choices: choicesOf(TRUTH) };
    if (one.type === 'string') return base;
    if (one.type && NUMBERS.includes(one.type)) return { ...base, numeric: true };
    return { ...base, json: true, long: true };
  });
}

export class FieldUnread extends Error {
  constructor(readonly field: string) { super(field); }
}

function valueOf(field: ActionField, text: string): unknown {
  if (field.numeric) { const number = Number(text); if (Number.isNaN(number)) throw new FieldUnread(field.id); return number; }
  if (!field.json) return text;
  try { return JSON.parse(text); } catch { throw new FieldUnread(field.id); }
}

export function commandInput(fields: ActionField[], filled: (fieldId: string) => string): { input: Record<string, unknown>; missing?: string } {
  const input: Record<string, unknown> = {};
  for (const field of fields) {
    const text = filled(field.id).trim();
    if (!text && field.required) return { input, missing: field.id };
    if (text) input[field.id] = valueOf(field, text);
  }
  return { input };
}
