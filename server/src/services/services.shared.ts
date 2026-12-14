export const SERVICE_FIELDS = ['token', 'api_key', 'bot_token', 'email', 'site', 'header_name', 'header_value', 'url', 'client_id', 'client_secret', 'auth_url', 'token_url', 'scope'] as const;
export const GRANT_FIELDS = ['access_token', 'refresh_token', 'expires_at'] as const;
export type ServiceFieldKey = (typeof SERVICE_FIELDS)[number];
export interface ServiceField { key: ServiceFieldKey; secret?: boolean; placeholder?: string; fallback?: string }
export type ServiceAuth = { kind: 'headers'; headers: Record<string, string> } | { kind: 'basic'; user: ServiceFieldKey; password: ServiceFieldKey } | { kind: 'address' };
export interface ServiceTest { method: 'GET' | 'POST'; url: string; body?: string; mustBeTrue?: string; account?: string }
export const ACTION_EFFECTS = ['read', 'write', 'destructive'] as const;
export type ActionEffect = (typeof ACTION_EFFECTS)[number];
export type ActionMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export interface Worded<T> { en: T; ru?: T }
export const worded = <T>(en: T, ru: T): Worded<T> => ({ en, ru });
export const wordsIn = <T>(words: Worded<T>, language: 'en' | 'ru'): T => words[language] ?? words.en;
export interface FieldWords { label: string; hint?: string; example?: string }
export interface FieldChoice { value: string; words: Worded<string> }
export interface ActionField { id: string; words: Worded<FieldWords>; required?: boolean; long?: boolean; whole?: boolean; numeric?: boolean; json?: boolean; list?: string; choices?: FieldChoice[] }
export interface ActionOutput { path: string; words: Worded<string> }
export interface ServiceList { id: string; path: string; items: string; value: string; label: string; needs?: string[]; whole?: string[]; mustBeTrue?: string; only?: { key: string; equals: number }; example?: ListExample }
export interface RunWatch { path: string; items: string; whole?: string[]; created: string; done: { key: string; among: string[] }; passed: { key: string; equals: string }; link: string }
type Given = Record<string, string>;
export interface ActionExample { values: Given; sends: { path: string; body?: unknown }; answer?: unknown }
export interface ListExample { values?: Given; asks: string; answer: unknown; options: { value: string; label: string }[] }
export interface EventExample { values?: Given; asks: string; answer: unknown; keys: string[] }
export interface ServiceAction { id: string; name: Worded<string>; group?: Worded<string>; outputs?: ActionOutput[]; method: ActionMethod; effect?: ActionEffect; path: string; body?: string; fields: ActionField[]; mustBeTrue?: string; sent?: { message: string; thread?: string }; watch?: RunWatch; example?: ActionExample }
export interface ServiceEvent { id: string; name: Worded<string>; path: string; items: string; key: string; whole?: string[]; mustBeTrue?: string; fields: ActionField[]; outputs?: ActionOutput[]; example?: EventExample }
export const SERVICE_CATEGORIES = ['code', 'tasks', 'chat', 'docs', 'deploy', 'payments', 'other'] as const;
export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];
export interface ServiceSpec {
  id: string;
  name: string;
  category?: ServiceCategory;
  about?: Worded<string>;
  icon?: string;
  popular: boolean;
  site: string;
  fields: ServiceField[];
  auth: ServiceAuth;
  test: ServiceTest;
  base?: string;
  oauth?: ServiceOauth;
  device?: ServiceDevice;
  actions?: ServiceAction[];
  lists?: ServiceList[];
  events?: ServiceEvent[];
}
export type Surface = Pick<ServiceSpec, 'actions' | 'lists' | 'events'>;
export interface ProductSpec extends Surface { id: string; account: string; name: string; icon?: string; base: string; scopes?: string[] }
const REF_MARK = ':';
export interface Ref { product: string | undefined; id: string }
export function refOf(value: string | undefined): Ref {
  const [first = '', second] = (value ?? '').split(REF_MARK);
  return second === undefined ? { product: undefined, id: first } : { product: first, id: second };
}
export const refTo = (product: string | undefined, id: string): string => (product ? `${product}${REF_MARK}${id}` : id);
export const ACTION_INPUT = 'in_';
export const ACTION_GONE = 'action';
export function stepLacks(action: ServiceAction | undefined, settings: Record<string, string> | undefined): ActionField | typeof ACTION_GONE | undefined {
  if (!action) return settings?.action ? ACTION_GONE : undefined;
  return action.fields.find((field) => field.required && !settings?.[`${ACTION_INPUT}${field.id}`]?.trim());
}
export interface ServiceGrant { tokenUrl: string; fields: ServiceField[]; redirect?: string }
export interface ServiceDevice extends ServiceGrant { codeUrl: string; scope: string; page: string }
export interface ServiceOauth extends ServiceGrant { authUrl: string; scope: string; ask?: Record<string, string>; apps: string }

export const AUTHOR_CONNECTION = '@author:';
export const authorService = (ref: string | undefined): string | undefined => (ref?.startsWith(AUTHOR_CONNECTION) ? ref.slice(AUTHOR_CONNECTION.length) : undefined);
export const OWN_OAUTH = 'oauth2';
export const OWN_SERVICE = 'http';

export type ServiceValues = Partial<Record<ServiceFieldKey | (typeof GRANT_FIELDS)[number], string>>;
export const grantOf = (spec: ServiceSpec, values: ServiceValues): ServiceGrant | undefined => (values.client_id === undefined ? undefined : spec.device ?? spec.oauth);
export const fieldsOf = (spec: ServiceSpec, values: ServiceValues): ServiceField[] => grantOf(spec, values)?.fields ?? spec.fields;
export const filled = (template: string, values: ServiceValues): string => template.replace(/\{([a-z_]+)\}/g, (whole, key: string) => values[[...SERVICE_FIELDS, ...GRANT_FIELDS].find((f) => f === key) ?? 'token'] ?? whole);

const PLACE = /\{(\w+)\}/g;
export const placesIn = (template: string | undefined): string[] => [...(template ?? '').matchAll(PLACE)].map((found) => found[1] ?? '');
const inPath = (value: string, whole: boolean) => (whole ? encodeURIComponent(value) : value.split('/').map(encodeURIComponent).join('/'));

export function filledPath(template: string, values: Record<string, string>, whole: string[] = []): string {
  const [route = '', query] = template.split('?');
  return route.replace(PLACE, (_, id: string) => inPath(values[id] ?? '', whole.includes(id))) + (query ? `?${query.replace(PLACE, (_, id: string) => encodeURIComponent(values[id] ?? ''))}` : '');
}

const MAX_OPTIONS = 300;
const isRow = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const optionText = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');

export const listAgreed = (list: ServiceList, reply: unknown): boolean => !list.mustBeTrue || (isRow(reply) && !!reply[list.mustBeTrue]);

export interface WatchedRun { done: boolean; passed: boolean; link: string; state: string }
export function runSince(watch: RunWatch, reply: unknown, since: number): WatchedRun | null {
  const rows = rowsIn(reply, watch.items);
  const started = (row: Record<string, unknown>) => Date.parse(optionText(row[watch.created]));
  const mine = rows.filter((row) => started(row) >= since).sort((a, b) => started(a) - started(b))[0];
  if (!mine) return null;
  const state = optionText(mine[watch.done.key]);
  return { done: watch.done.among.includes(state), passed: optionText(mine[watch.passed.key]) === watch.passed.equals, link: optionText(mine[watch.link]), state: optionText(mine[watch.passed.key]) || state };
}

const rowsIn = (reply: unknown, items: string): Record<string, unknown>[] => {
  const held = items ? (isRow(reply) ? reply[items] : undefined) : reply;
  return Array.isArray(held) ? held.filter(isRow) : [];
};

export interface EventRow { key: string; row: Record<string, unknown> }
export const eventAgreed = (event: ServiceEvent, reply: unknown): boolean => !event.mustBeTrue || (isRow(reply) && !!reply[event.mustBeTrue]);
export const eventRows = (event: ServiceEvent, reply: unknown): EventRow[] => rowsIn(reply, event.items).map((row) => ({ key: optionText(row[event.key]), row })).filter((one) => one.key);

export function optionsFrom(list: ServiceList, reply: unknown): { value: string; label: string }[] {
  const rows = rowsIn(reply, list.items);
  const only = list.only;
  const kept = only ? rows.filter((row) => row[only.key] === only.equals) : rows;
  return kept.map((row) => ({ value: optionText(row[list.value]), label: optionText(row[list.label]) || optionText(row[list.value]) })).filter((one) => one.value).slice(0, MAX_OPTIONS);
}


export const actionEffect = (action: Pick<ServiceAction, 'method' | 'effect'>): ActionEffect => action.effect ?? (action.method === 'GET' ? 'read' : action.method === 'DELETE' ? 'destructive' : 'write');
