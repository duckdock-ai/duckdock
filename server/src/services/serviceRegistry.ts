import { z } from 'zod';
import { bodyTemplate } from './actionRequest.js';
import { actionExampleProblem, eventExampleProblem, listExampleProblem } from './exampleCheck.js';
import { ACTION_EFFECTS, SERVICE_CATEGORIES, SERVICE_FIELDS, placesIn, type ActionField, type ProductSpec, type Ref, type ServiceAction, type ServiceEvent, type ServiceOauth, type Surface, type ServiceList, type ServiceSpec } from './services.shared.js';

const MAX_NAME_CHARS = 80;
const name = z.string().min(1).max(MAX_NAME_CHARS);
const id = z.string().regex(/^[a-z][a-z0-9_.-]*$/).max(MAX_NAME_CHARS);
const fieldId = z.string().regex(/^[a-z][a-z0-9_]*$/).max(MAX_NAME_CHARS);
const MAX_ABOUT_CHARS = 120;
const worded = <T extends z.ZodType>(of: T) => z.object({ en: of, ru: of.optional() });
const formField = z.object({ key: z.enum(SERVICE_FIELDS), secret: z.boolean().optional(), placeholder: z.string().optional(), fallback: z.string().optional() });
const fieldWords = z.object({ label: name, hint: z.string().optional(), example: z.string().optional() });
const choice = z.object({ value: z.string().min(1), words: worded(name) });
const actionField = z.object({ id: fieldId, words: worded(fieldWords), required: z.boolean().optional(), long: z.boolean().optional(), whole: z.boolean().optional(), numeric: z.boolean().optional(), json: z.boolean().optional(), list: fieldId.optional(), choices: z.array(choice).min(1).optional() });
const output = z.object({ path: z.string().regex(/^[\w.-]+$/), words: worded(name) });
const path = z.string().startsWith('/');
const keyed = z.object({ key: z.string().min(1) });
const watch = z.object({ path, items: z.string(), whole: z.array(fieldId).optional(), created: z.string().min(1), done: keyed.extend({ among: z.array(z.string()).min(1) }), passed: keyed.extend({ equals: z.string() }), link: z.string() });
const given = z.record(z.string(), z.string());
const action = z.object({ id: fieldId, name: worded(name), group: worded(name).optional(), outputs: z.array(output).optional(), method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']), effect: z.enum(ACTION_EFFECTS).optional(), path, body: z.string().optional(), fields: z.array(actionField), mustBeTrue: z.string().optional(), sent: z.object({ message: z.string().min(1), thread: z.string().min(1).optional() }).optional(), watch: watch.optional(), example: z.object({ values: given, sends: z.object({ path, body: z.unknown().optional() }), answer: z.unknown().optional() }).optional() });
const list = z.object({ id: fieldId, path, items: z.string(), value: z.string().min(1), label: z.string().min(1), needs: z.array(fieldId).optional(), whole: z.array(fieldId).optional(), mustBeTrue: z.string().optional(), only: keyed.extend({ equals: z.number() }).optional(), example: z.object({ values: given.optional(), asks: path, answer: z.unknown(), options: z.array(z.object({ value: z.string(), label: z.string() })) }).optional() });
const event = z.object({ id: fieldId, name: worded(name), path, items: z.string(), key: z.string().min(1), whole: z.array(fieldId).optional(), mustBeTrue: z.string().optional(), fields: z.array(actionField), outputs: z.array(output).optional(), example: z.object({ values: given.optional(), asks: path, answer: z.unknown(), keys: z.array(z.string()) }).optional() });
const auth = z.discriminatedUnion('kind', [z.object({ kind: z.literal('headers'), headers: z.record(z.string(), z.string()) }), z.object({ kind: z.literal('basic'), user: z.enum(SERVICE_FIELDS), password: z.enum(SERVICE_FIELDS) }), z.object({ kind: z.literal('address') })]);
const surface = { actions: z.array(action).optional(), lists: z.array(list).optional(), events: z.array(event).optional() };
const shape = z.object({
  id, name: z.string().max(MAX_NAME_CHARS), category: z.enum(SERVICE_CATEGORIES).optional(), about: worded(z.string().max(MAX_ABOUT_CHARS)).optional(), icon: z.string().optional(), popular: z.boolean(), site: z.string(), fields: z.array(formField), auth,
  test: z.object({ method: z.enum(['GET', 'POST']), url: z.string().min(1), body: z.string().optional(), mustBeTrue: z.string().optional(), account: z.string().optional() }),
  base: z.string().optional(),
  oauth: z.object({ authUrl: z.string().min(1), tokenUrl: z.string().min(1), scope: z.string(), ask: z.record(z.string(), z.string()).optional(), fields: z.array(formField), apps: z.string() }).optional(),
  device: z.object({ codeUrl: z.string().min(1), tokenUrl: z.string().min(1), scope: z.string(), page: z.string().min(1), redirect: z.url().optional(), fields: z.array(formField) }).optional(),
  ...surface,
});

const productShape = z.object({ id, account: id, name, icon: z.string().optional(), base: z.url(), scopes: z.array(z.string().min(1)).optional(), ...surface });

const repeated = (ids: string[]): string | undefined => ids.find((one, at) => ids.indexOf(one) !== at);
const unknownIn = (asked: string[], known: string[]): string | undefined => asked.find((one) => !known.includes(one));

function fieldsProblem(spec: Surface, owner: string, fields: ActionField[], places: string[]): string | null {
  const ids = fields.map((field) => field.id);
  const twice = repeated(ids);
  if (twice) return `${owner} has the field "${twice}" twice`;
  const place = unknownIn(places, ids);
  if (place) return `${owner} uses {${place}}, which is not one of its fields; write braces that are not a field with spaces inside`;
  const choosing = fields.find((field) => field.list && field.choices) ?? fields.find((field) => repeated((field.choices ?? []).map((given) => given.value)));
  if (choosing) return `the field "${choosing.id}" of ${owner} has a list and choices at once, or the same choice twice`;
  for (const field of fields) {
    if (!field.list) continue;
    const from = spec.lists?.find((listed) => listed.id === field.list);
    if (!from) return `the field "${field.id}" of ${owner} names the list "${field.list}", which the service does not have`;
    const needed = unknownIn(from.needs ?? [], ids);
    if (needed) return `the list "${from.id}" needs the field "${needed}", which ${owner} does not have`;
  }
  return null;
}

function actionProblem(spec: Surface, one: ServiceAction): string | null {
  if (one.body !== undefined && bodyTemplate(one.body) === undefined) return `the body of the action "${one.id}" is not JSON`;
  const problem = fieldsProblem(spec, `the action "${one.id}"`, one.fields, [...placesIn(one.path), ...placesIn(one.body), ...placesIn(one.watch?.path)]) ?? actionExampleProblem(one);
  return problem && !problem.startsWith('the action') ? `the action "${one.id}": ${problem}` : problem;
}

function listProblem(one: ServiceList): string | null {
  const place = unknownIn(placesIn(one.path), one.needs ?? []);
  if (place) return `the list "${one.id}" uses {${place}} in its path without naming it in needs`;
  const problem = listExampleProblem(one);
  return problem ? `the list "${one.id}": ${problem}` : null;
}

function eventProblem(spec: Surface, one: ServiceEvent): string | null {
  const problem = fieldsProblem(spec, `the event "${one.id}"`, one.fields, placesIn(one.path));
  if (problem) return problem;
  const wrong = eventExampleProblem(one);
  return wrong ? `the event "${one.id}": ${wrong}` : null;
}

function surfaceProblem(spec: Surface): string | null {
  const twice = repeated((spec.actions ?? []).map((one) => one.id)) ?? repeated((spec.lists ?? []).map((one) => one.id)) ?? repeated((spec.events ?? []).map((one) => one.id));
  if (twice) return `"${twice}" is there twice`;
  for (const one of spec.lists ?? []) { const problem = listProblem(one); if (problem) return problem; }
  for (const one of spec.actions ?? []) { const problem = actionProblem(spec, one); if (problem) return problem; }
  for (const one of spec.events ?? []) { const problem = eventProblem(spec, one); if (problem) return problem; }
  return null;
}

const shapeProblem = (read: { success: true } | { success: false; error: z.ZodError }): string | null => (read.success ? null : read.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '));

export function specProblem(given: unknown): string | null {
  const read = shape.safeParse(given);
  return read.success ? surfaceProblem(read.data) : shapeProblem(read);
}

export function productProblem(given: unknown): string | null {
  const read = productShape.safeParse(given);
  return read.success ? surfaceProblem(read.data) : shapeProblem(read);
}

const known = new Map<string, ServiceSpec>();

export const services = (): ServiceSpec[] => [...known.values()];
export const serviceSpec = (serviceId: string | undefined): ServiceSpec | undefined => (serviceId === undefined ? undefined : known.get(serviceId));
const knownProducts = new Map<string, ProductSpec>();
export const products = (): ProductSpec[] => [...knownProducts.values()];

export function surfaceOf(serviceId: string | undefined, product?: string): (Surface & { base?: string | undefined }) | undefined {
  if (!product) return serviceSpec(serviceId);
  const found = knownProducts.get(product);
  return found && found.account === serviceId ? found : undefined;
}
export const actionOf = (serviceId: string | undefined, ref: Ref): ServiceAction | undefined => surfaceOf(serviceId, ref.product)?.actions?.find((one) => one.id === ref.id);
export const eventOf = (serviceId: string | undefined, ref: Ref): ServiceEvent | undefined => surfaceOf(serviceId, ref.product)?.events?.find((one) => one.id === ref.id);
export const listOf = (serviceId: string | undefined, ref: Ref): ServiceList | undefined => surfaceOf(serviceId, ref.product)?.lists?.find((one) => one.id === ref.id);

const SCOPE_GAP = ' ';
export function signInOf(spec: ServiceSpec): ServiceOauth | undefined {
  if (!spec.oauth) return undefined;
  const wanted = products().filter((one) => one.account === spec.id).flatMap((one) => one.scopes ?? []);
  return { ...spec.oauth, scope: [...new Set([...spec.oauth.scope.split(SCOPE_GAP), ...wanted])].filter(Boolean).join(SCOPE_GAP) };
}

export function addProduct(spec: ProductSpec): () => void {
  const problem = productProblem(spec);
  if (problem) throw new Error(`the product "${spec.id}" is described wrongly: ${problem}`);
  if (knownProducts.has(spec.id)) throw new Error(`the product "${spec.id}" is already registered`);
  knownProducts.set(spec.id, spec);
  return () => { knownProducts.delete(spec.id); };
}

export function addService(spec: ServiceSpec): () => void {
  const problem = specProblem(spec);
  if (problem) throw new Error(`the service "${spec.id}" is described wrongly: ${problem}`);
  if (known.has(spec.id)) throw new Error(`the service "${spec.id}" is already registered`);
  known.set(spec.id, spec);
  return () => { known.delete(spec.id); };
}
