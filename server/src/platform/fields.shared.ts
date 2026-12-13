import { isNode, textOf, type JsonNode } from './jsonish.shared.js';
export const FIELD_KINDS = ['text', 'long', 'secret', 'number', 'integer', 'boolean', 'choice', 'choices', 'date', 'file', 'files'] as const;
export const SECRET_FORMAT = 'password';
export type FieldKind = (typeof FIELD_KINDS)[number];
export interface FieldChoice { value: string; label: string }
export interface ShowWhen { field: string; equals: unknown }
export interface Field {
  id: string; kind: FieldKind; title: string; description: string; required: boolean;
  fallback?: unknown; choices: FieldChoice[]; min?: number; max?: number; accept?: string; showWhen?: ShowWhen;
}
export interface StoredFile { id: string; name: string; mime: string; bytes: number }
export type FieldValues = Record<string, unknown>;

export const FILE_FORMAT = 'file';
const WORDS = 'x-duckdock-words';
const WIDGET = 'x-duckdock-widget';
const ACCEPT = 'x-duckdock-accept';
const SHOW_WHEN = 'x-duckdock-show-when';
const LONG = 'long';

type Node = JsonNode;
const text = textOf;
const number = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined);

function wordsOf(node: Node, language: string): { title: string; description: string } {
  const words = isNode(node[WORDS]) ? node[WORDS][language] : undefined;
  const local = isNode(words) ? words : {};
  return { title: text(local.title) || text(node.title), description: text(local.description) || text(node.description) };
}

function choicesOf(node: Node): FieldChoice[] {
  if (Array.isArray(node.enum)) return node.enum.map((value) => ({ value: String(value), label: String(value) }));
  if (Array.isArray(node.oneOf)) return node.oneOf.filter(isNode).map((one) => ({ value: String(one.const), label: text(one.title) || String(one.const) }));
  return [];
}

function kindOf(node: Node): FieldKind {
  const items = isNode(node.items) ? node.items : null;
  if (node.type === 'array' && items) return items.format === FILE_FORMAT ? 'files' : 'choices';
  if (choicesOf(node).length) return 'choice';
  if (node.type === 'boolean') return 'boolean';
  if (node.type === 'integer') return 'integer';
  if (node.type === 'number') return 'number';
  if (node.format === FILE_FORMAT) return 'file';
  if (node.format === 'date') return 'date';
  if (node.format === SECRET_FORMAT) return 'secret';
  return node[WIDGET] === LONG ? 'long' : 'text';
}

function showWhenOf(node: Node): ShowWhen | undefined {
  const rule = node[SHOW_WHEN];
  return isNode(rule) && typeof rule.field === 'string' ? { field: rule.field, equals: rule.equals } : undefined;
}

function fieldOf(id: string, node: Node, required: boolean, language: string): Field {
  const kind = kindOf(node);
  const items = isNode(node.items) ? node.items : {};
  const min = number(node.minimum) ?? number(node.minItems);
  const max = number(node.maximum) ?? number(node.maxItems);
  const accept = text(node[ACCEPT]) || text(items[ACCEPT]);
  const showWhen = showWhenOf(node);
  return {
    id, kind, ...wordsOf(node, language), title: wordsOf(node, language).title || id, required,
    choices: kind === 'choices' ? choicesOf(items) : choicesOf(node),
    ...(node.default !== undefined ? { fallback: node.default } : {}),
    ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}),
    ...(accept ? { accept } : {}), ...(showWhen ? { showWhen } : {}),
  };
}

export function fieldsOf(schema: unknown, language: string): Field[] {
  if (!isNode(schema) || !isNode(schema.properties)) return [];
  const required = new Set(Array.isArray(schema.required) ? schema.required.filter((one): one is string => typeof one === 'string') : []);
  return Object.entries(schema.properties).filter(([, node]) => isNode(node)).map(([id, node]) => fieldOf(id, isNode(node) ? node : {}, required.has(id), language));
}

export const isShown = (field: Field, values: FieldValues): boolean => !field.showWhen || values[field.showWhen.field] === field.showWhen.equals;

export const fileIdsOf = (fields: Field[], values: FieldValues): string[] => fields.flatMap((field) => {
  const value = values[field.id];
  if (field.kind === 'file') return typeof value === 'string' && value ? [value] : [];
  if (field.kind === 'files') return Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : [];
  return [];
});

export function startingValues(fields: Field[]): FieldValues {
  return Object.fromEntries(fields.filter((field) => field.fallback !== undefined).map((field) => [field.id, field.fallback]));
}

function propertyOf(field: Field): Record<string, unknown> {
  const words = { title: field.title, ...(field.description ? { description: field.description } : {}) };
  const accept = field.accept ? { [ACCEPT]: field.accept } : {};
  const choices = { enum: field.choices.map((choice) => choice.value) };
  const bounds = { ...(field.min !== undefined ? { minimum: field.min } : {}), ...(field.max !== undefined ? { maximum: field.max } : {}) };
  const kinds: Record<FieldKind, Record<string, unknown>> = {
    text: { type: 'string' }, long: { type: 'string', [WIDGET]: LONG }, secret: { type: 'string', format: SECRET_FORMAT }, number: { type: 'number', ...bounds }, integer: { type: 'integer', ...bounds },
    boolean: { type: 'boolean' }, choice: { type: 'string', ...choices }, choices: { type: 'array', items: { type: 'string', ...choices } },
    date: { type: 'string', format: 'date' }, file: { type: 'string', format: FILE_FORMAT, ...accept }, files: { type: 'array', items: { type: 'string', format: FILE_FORMAT, ...accept } },
  };
  return { ...kinds[field.kind], ...words, ...(field.fallback !== undefined ? { default: field.fallback } : {}), ...(field.showWhen ? { [SHOW_WHEN]: field.showWhen } : {}) };
}

export function schemaOf(fields: Field[]): Record<string, unknown> | null {
  if (!fields.length) return null;
  return { type: 'object', properties: Object.fromEntries(fields.map((field) => [field.id, propertyOf(field)])), required: fields.filter((field) => field.required).map((field) => field.id) };
}
