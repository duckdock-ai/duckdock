import { z } from 'zod';
import { m } from '../platform/i18n.js';
import { freeSlug } from '../platform/slug.shared.js';
import type { ProcessFiles, ProcessFormat } from './processFormat.js';
import { agentShape, baseFields, layerBodyShape, processBodyShape, type BaseModel, type ProcessAgent, type ProcessRead } from './processModel.js';

const PROCESS_DIR = '.duckdock';
const PROCESS_PATH = `${PROCESS_DIR}/process.yaml`;
const AGENTS_PATH = `${PROCESS_DIR}/agents`;
const AGENT_SUFFIX = '.md';
export const PROCESS_VERSION = 'duckdock.process/v1';
const FRONT = '---';
const INDENT = 2;
const AGENT_FALLBACK = 'agent';

const frontShape = z.record(z.string(), z.unknown());
const versionShape = z.object({ version: z.string() }).loose();
const versionField = { version: z.literal(PROCESS_VERSION).describe('The version of this specification the file is written in') };
const baseFileShape = z.object(versionField).extend(processBodyShape.shape).extend(baseFields).strict();
const layerFileShape = z.object(versionField).extend(layerBodyShape.shape).strict();
export const processFileShape = z.union([baseFileShape, layerFileShape]);
const EXTENDS_FIELD = 'extends';
export const agentFrontShape = agentShape.omit({ prompt: true }).extend({ name: agentShape.shape.name.optional().describe('The name of the agent; left out, it is the file name. Given, the file name must be made from it') }).strict();
const isAgentPath = (path: string) => path.startsWith(`${AGENTS_PATH}/`) && path.endsWith(AGENT_SUFFIX);

const problemOf = (path: string, error: z.ZodError) => m().processFile.unreadable(path, error.issues.map((issue) => `${issue.path.join('.') || '(file)'}: ${issue.message}`).join('; '));

function yamlOf(path: string, text: string): unknown {
  try { return Bun.YAML.parse(text); } catch (e) { throw new Error(m().processFile.unreadable(path, e instanceof Error ? e.message : String(e))); }
}

const EXTENSION = /^x-/;
const withoutExtensions = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutExtensions);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !EXTENSION.test(key)).map(([key, inner]) => [key, withoutExtensions(inner)]));
};

const stemOf = (path: string) => path.slice(AGENTS_PATH.length + 1, -AGENT_SUFFIX.length);
const fileStemFits = (stem: string, name: string) => { const base = freeSlug(name, new Set(), AGENT_FALLBACK); return stem === base || new RegExp(`^${base}-\\d+$`).test(stem); };

function agentOf(path: string, text: string): ProcessAgent {
  const lines = text.split('\n');
  const end = lines.indexOf(FRONT, 1);
  if (lines[0] !== FRONT || end < 0) throw new Error(m().processFile.unreadable(path, m().processFile.noFrontMatter));
  const prompt = lines.slice(end + 1).join('\n').replace(/^\n/, '').trimEnd();
  const front = frontShape.safeParse(yamlOf(path, lines.slice(1, end).join('\n')));
  if (!front.success) throw new Error(problemOf(path, front.error));
  const fields = agentFrontShape.safeParse(withoutExtensions(front.data));
  if (!fields.success) throw new Error(problemOf(path, fields.error));
  const stem = stemOf(path);
  if (fields.data.name !== undefined && !fileStemFits(stem, fields.data.name)) throw new Error(m().processFile.unreadable(path, m().processFile.agentNameDiffers(fields.data.name, stem)));
  const read = agentShape.safeParse({ ...fields.data, name: fields.data.name ?? stem, prompt });
  if (!read.success) throw new Error(problemOf(path, read.error));
  return read.data;
}

const agentsIn = (files: ProcessFiles) => Object.entries(files).filter(([path]) => isAgentPath(path)).sort(([a], [b]) => a.localeCompare(b)).map(([path, body]) => agentOf(path, body));

function read(files: ProcessFiles): ProcessRead {
  const text = files[PROCESS_PATH];
  if (text === undefined) throw new Error(m().processFile.missing(PROCESS_PATH));
  const raw = yamlOf(PROCESS_PATH, text);
  const version = versionShape.safeParse(raw);
  if (!version.success) throw new Error(m().processFile.unreadable(PROCESS_PATH, m().processFile.noVersion(PROCESS_VERSION)));
  if (version.data.version !== PROCESS_VERSION) throw new Error(m().processFile.unreadable(PROCESS_PATH, m().processFile.otherVersion(version.data.version, PROCESS_VERSION)));
  if (EXTENDS_FIELD in version.data) {
    const layer = layerFileShape.safeParse(withoutExtensions(raw));
    if (!layer.success) throw new Error(problemOf(PROCESS_PATH, layer.error));
    const { version: _version, ...body } = layer.data;
    return { kind: 'layer', layer: { ...body, params: body.params ?? {}, permissions: body.permissions ?? [], agents: agentsIn(files) } };
  }
  const parsed = baseFileShape.safeParse(withoutExtensions(raw));
  if (!parsed.success) throw new Error(problemOf(PROCESS_PATH, parsed.error));
  const { version: _version, ...body } = parsed.data;
  return { kind: 'base', base: { ...body, agents: agentsIn(files) } };
}

const EMPTY_ON_NEXT_LINE = /:\n\s+(\[\]|\{\})$/gm;
const clean = (text: string) => `${text.split('\n').map((line) => line.trimEnd()).join('\n').replace(EMPTY_ON_NEXT_LINE, ': $1').trimEnd()}\n`;
const yamlText = (value: unknown) => clean(Bun.YAML.stringify(value, null, INDENT));

function agentText({ prompt, ...fields }: ProcessAgent): string {
  return `${FRONT}\n${yamlText(fields)}${FRONT}\n\n${prompt.trimEnd()}\n`;
}

function write({ agents, ...body }: BaseModel): ProcessFiles {
  const taken = new Set<string>();
  const files: ProcessFiles = { [PROCESS_PATH]: yamlText({ version: PROCESS_VERSION, ...body }) };
  for (const agent of agents) {
    const slug = freeSlug(agent.name, taken, AGENT_FALLBACK);
    taken.add(slug);
    files[`${AGENTS_PATH}/${slug}${AGENT_SUFFIX}`] = agentText(agent);
  }
  return files;
}

export const yamlFormat: ProcessFormat = { dir: PROCESS_DIR, main: PROCESS_PATH, owns: (path) => path === PROCESS_PATH || isAgentPath(path), read, write };
