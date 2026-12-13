import { z } from 'zod';
import { schemaOf, type Field as FormField } from '../platform/fields.shared.js';

const Input = z.object({
  name: z.string().optional(), type: z.string().optional(), value: z.string().optional(), valueHint: z.string().optional(), default: z.string().optional(),
  description: z.string().optional(), isRequired: z.boolean().optional(), isSecret: z.boolean().optional(), choices: z.array(z.string()).optional(),
}).loose();
type Input = z.infer<typeof Input>;
const Package = z.object({
  registryType: z.string(), identifier: z.string(), version: z.string().optional(), runtimeHint: z.string().optional(),
  transport: z.object({ type: z.string() }).loose(), packageArguments: z.array(Input).optional(), runtimeArguments: z.array(Input).optional(), environmentVariables: z.array(Input).optional(),
}).loose();
type Package = z.infer<typeof Package>;
const Remote = z.object({ type: z.string(), url: z.string(), headers: z.array(Input).optional(), variables: z.record(z.string(), Input).optional() }).loose();
type Remote = z.infer<typeof Remote>;
export const RegistryServer = z.object({
  name: z.string(), title: z.string().optional(), description: z.string().default(''), version: z.string(), websiteUrl: z.string().optional(),
  repository: z.object({ url: z.string().optional() }).loose().optional(), packages: z.array(Package).optional(), remotes: z.array(Remote).optional(),
}).loose();
export type RegistryServer = z.infer<typeof RegistryServer>;
const OFFICIAL = 'io.modelcontextprotocol.registry/official';
export const RegistryEntry = z.object({ server: RegistryServer, _meta: z.record(z.string(), z.unknown()).optional() }).loose();
export const RegistryPage = z.object({ servers: z.array(RegistryEntry), metadata: z.object({ nextCursor: z.string().nullish() }).loose().optional() }).loose();
const Official = z.object({ status: z.string().default('active') }).loose();

type Part = string | { field: string };
interface Field { id: string; input: Input; secret: boolean; place: 'env' | 'header' | 'arg' | 'url' }
interface Plan { id: string; kind: 'stdio' | 'http'; label: string; parts: Part[]; fields: Field[] }

interface Runner { command: string[]; spec: (id: string, version: string) => string; afterSpec: string[] }
const RUNNERS: Record<string, Runner> = {
  npm: { command: ['npx', '-y'], spec: (id, v) => (v ? `${id}@${v}` : id), afterSpec: [] },
  pypi: { command: ['uvx'], spec: (id, v) => (v ? `${id}==${v}` : id), afterSpec: [] },
  oci: { command: ['docker', 'run', '-i', '--rm'], spec: (id, v) => (v ? `${id}:${v}` : id), afterSpec: [] },
  nuget: { command: ['dnx'], spec: (id, v) => (v ? `${id}@${v}` : id), afterSpec: ['--yes', '--'] },
};
const STDIO = 'stdio';
const REMOTE_KINDS = new Set(['streamable-http', 'sse']);
const FIELD_ID = /[^A-Za-z0-9_]/g;

const fieldId = (prefix: string, name: string) => `${prefix}_${name.replace(/^-+/, '').replace(FIELD_ID, '_')}`;

function argParts(args: Input[], fields: Field[]): Part[] {
  return args.flatMap((arg, index): Part[] => {
    const given = arg.value ?? arg.default;
    const flag = arg.type === 'named' && arg.name ? [arg.name] : [];
    if (given !== undefined) return [...flag, given];
    if (!arg.isRequired) return arg.type === 'named' && !arg.valueHint ? flag : [];
    const id = fieldId('arg', arg.name ?? arg.valueHint ?? String(index));
    fields.push({ id, input: { ...arg, name: arg.valueHint ?? arg.name }, secret: arg.isSecret === true, place: 'arg' });
    return [...flag, { field: id }];
  });
}

function packagePlan(pkg: Package, index: number): Plan | null {
  const runner = RUNNERS[pkg.registryType];
  if (!runner || pkg.transport.type !== STDIO) return null;
  const env = pkg.environmentVariables ?? [];
  const fields: Field[] = env.filter((one) => one.name).map((one) => ({ id: one.name ?? '', input: one, secret: one.isSecret === true, place: 'env' }));
  const passEnv = pkg.registryType === 'oci' ? fields.flatMap((one) => ['-e', one.id]) : [];
  const runtime = argParts(pkg.runtimeArguments ?? [], fields);
  const spec = runner.spec(pkg.identifier, pkg.version ?? '');
  const packageArgs = argParts(pkg.packageArguments ?? [], fields);
  const after = runner.afterSpec.filter((word) => word !== '--' || packageArgs.length);
  return { id: `package:${index}`, kind: 'stdio', label: `${pkg.registryType} · ${pkg.identifier}`, parts: [...runner.command, ...passEnv, ...runtime, spec, ...after, ...packageArgs], fields };
}

function remotePlan(remote: Remote, index: number): Plan | null {
  if (!REMOTE_KINDS.has(remote.type)) return null;
  const fields: Field[] = [
    ...Object.entries(remote.variables ?? {}).map(([name, input]): Field => ({ id: fieldId('url', name), input: { ...input, name, isRequired: input.isRequired ?? true }, secret: input.isSecret === true, place: 'url' })),
    ...(remote.headers ?? []).filter((one) => one.name).map((one): Field => ({ id: one.name ?? '', input: { ...one, default: one.default ?? one.value }, secret: one.isSecret === true, place: 'header' })),
  ];
  return { id: `remote:${index}`, kind: 'http', label: `${remote.type} · ${new URL(remote.url.replace(/\{[^}]*\}/g, 'x')).host}`, parts: [remote.url], fields };
}

const plansOf = (server: RegistryServer): Plan[] => [
  ...(server.remotes ?? []).map(remotePlan),
  ...(server.packages ?? []).map(packagePlan),
].filter((plan): plan is Plan => plan !== null);

const shownField = (field: Field): FormField => ({
  id: field.id, title: field.input.name ?? field.id, description: field.input.description ?? '', required: field.input.isRequired === true,
  kind: field.secret ? 'secret' : field.input.choices?.length ? 'choice' : 'text',
  choices: (field.input.choices ?? []).map((value) => ({ value, label: value })),
  ...(field.input.default !== undefined ? { fallback: field.input.default } : {}),
});

export const settingsOf = (fields: Field[]): Record<string, unknown> | null => schemaOf(fields.map(shownField));

const quoted = (word: string) => (/[\s"']/.test(word) ? `"${word.replace(/"/g, '')}"` : word);
const shownPart = (part: Part, fields: Field[]) => (typeof part === 'string' ? part : `<${fields.find((one) => one.id === part.field)?.input.name ?? part.field}>`);

export interface Way { id: string; kind: 'stdio' | 'http'; label: string; target: string; settings: Record<string, unknown> | null }
export interface Offer { name: string; title: string; description: string; version: string; website: string; status: string; ways: Way[] }

export function offerOf(entry: z.infer<typeof RegistryEntry>): Offer {
  const { server } = entry;
  const status = Official.safeParse(entry._meta?.[OFFICIAL]).data?.status ?? 'active';
  return {
    name: server.name, title: server.title ?? server.name.split('/').pop() ?? server.name, description: server.description, version: server.version,
    website: server.websiteUrl ?? server.repository?.url ?? '', status,
    ways: plansOf(server).map((plan) => ({ id: plan.id, kind: plan.kind, label: plan.label, target: plan.parts.map((part) => shownPart(part, plan.fields)).map(quoted).join(' '), settings: settingsOf(plan.fields) })),
  };
}

export interface Launch { kind: 'stdio' | 'http'; target: string; secrets: string; settings: Record<string, unknown> | null }

export function launchOf(server: RegistryServer, wayId: string, values: Record<string, string>): Launch | null {
  const plan = plansOf(server).find((one) => one.id === wayId);
  if (!plan) return null;
  const valueOf = (id: string) => values[id] ?? '';
  const filled = plan.parts.map((part) => (typeof part === 'string' ? part : valueOf(part.field)));
  const target = plan.kind === 'http'
    ? plan.fields.filter((field) => field.place === 'url').reduce((url, field) => url.replaceAll(`{${field.input.name ?? ''}}`, encodeURIComponent(valueOf(field.id))), filled.join(''))
    : filled.map(quoted).join(' ');
  const secrets = plan.fields.filter((field) => (field.place === 'env' || field.place === 'header') && valueOf(field.id)).map((field) => `${field.id}=${valueOf(field.id)}`).join('\n');
  return { kind: plan.kind, target, secrets, settings: settingsOf(plan.fields) };
}
