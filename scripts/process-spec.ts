import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { agentFrontShape, PROCESS_VERSION, processFileShape } from '../server/src/admin/processYaml.js';

const ROOT = resolve(import.meta.dirname, '..');
const SPEC = 'spec/process';
const REFERENCE = `${SPEC}/README.md`;
const SCHEMA_BASE = 'https://duckdock.ai/spec/process/v1';
const EXTENSIONS = '^x-';
const DRAFT = 'https://json-schema.org/draft/2020-12/schema';
const INDENT = 2;
const SCHEMAS = [
  { file: `${SPEC}/schema/process.v1.schema.json`, id: `${SCHEMA_BASE}/process.schema.json`, title: `.duckdock/process.yaml (${PROCESS_VERSION})`, shape: processFileShape },
  { file: `${SPEC}/schema/agent.v1.schema.json`, id: `${SCHEMA_BASE}/agent.schema.json`, title: `.duckdock/agents/<name>.md front matter (${PROCESS_VERSION})`, shape: agentFrontShape },
];

const node = z.record(z.string(), z.unknown());
function openToExtensions(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(openToExtensions);
  const read = node.safeParse(value);
  if (!read.success) return value;
  const inner = Object.fromEntries(Object.entries(read.data).map(([key, one]) => [key, openToExtensions(one)]));
  return inner.additionalProperties === false ? { ...inner, patternProperties: { [EXTENSIONS]: {} } } : inner;
}

const schemaText = (one: (typeof SCHEMAS)[number]) => `${JSON.stringify({ $schema: DRAFT, $id: one.id, title: one.title, ...node.parse(openToExtensions(z.toJSONSchema(one.shape, { io: 'input' }))) }, null, INDENT)}\n`;

function fieldNames(value: unknown, into: Set<string>): Set<string> {
  if (Array.isArray(value)) { for (const one of value) fieldNames(one, into); return into; }
  const read = node.safeParse(value);
  if (!read.success) return into;
  const properties = node.safeParse(read.data.properties);
  if (properties.success && read.data.type === 'object') for (const key of Object.keys(properties.data)) into.add(key);
  for (const one of Object.values(read.data)) fieldNames(one, into);
  return into;
}

export function processSpecDrift(): string[] {
  const reference = existsSync(join(ROOT, REFERENCE)) ? readFileSync(join(ROOT, REFERENCE), 'utf8') : '';
  return SCHEMAS.flatMap((one) => {
    const made = schemaText(one);
    const kept = existsSync(join(ROOT, one.file)) ? readFileSync(join(ROOT, one.file), 'utf8') : '';
    const stale = kept === made ? [] : [`${one.file} differs from the shapes the importer reads: run bun run spec`];
    const missing = [...fieldNames(z.toJSONSchema(one.shape, { io: 'input' }), new Set())].filter((field) => !reference.includes(`\`${field}\``)).map((field) => `${REFERENCE} does not describe the field ${field}`);
    return [...stale, ...missing];
  });
}

if (import.meta.main) {
  for (const one of SCHEMAS) {
    mkdirSync(join(ROOT, one.file, '..'), { recursive: true });
    writeFileSync(join(ROOT, one.file), schemaText(one));
  }
  console.log(`spec: wrote ${SCHEMAS.map((one) => one.file).join(', ')}`);
}
