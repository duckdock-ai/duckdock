import { z } from 'zod';
import { getSetting, setSetting } from '../db.js';
import { open, seal } from '../agents/connections.js';
import { readJson } from '../platform/stored.js';

const schemas = new Map<string, z.ZodObject>();
export const SETTINGS_PREFIX = 'plugin.';
export const settingsPrefixOf = (plugin: string) => `${SETTINGS_PREFIX}${plugin}.`;
const keyOf = (plugin: string, key: string) => `${settingsPrefixOf(plugin)}${key}`;
const propertyShape = z.object({ secret: z.boolean().optional() });
const shapeOf = z.object({ properties: z.record(z.string(), z.unknown()).default({}) });

export const secretField = () => z.string().meta({ secret: true });
export const settingsSchemaOf = (plugin: string) => schemas.get(plugin);
export function addSettings(plugin: string, schema: z.ZodObject): () => void {
  if (schemas.has(plugin)) throw new Error(`the plugin "${plugin}" has settings already`);
  schemas.set(plugin, schema);
  return () => { schemas.delete(plugin); };
}

function described(schema: z.ZodObject) {
  const json = z.toJSONSchema(schema, { io: 'input' });
  const properties = shapeOf.parse(json).properties;
  const secrets = Object.keys(properties).filter((key) => propertyShape.safeParse(properties[key]).data?.secret === true);
  return { json, keys: Object.keys(properties), secrets };
}

function stored(plugin: string, key: string, secret: boolean): unknown {
  const raw = getSetting(keyOf(plugin, key));
  if (!raw) return undefined;
  return secret ? open(raw) : readJson(raw, z.unknown(), undefined);
}

export function pluginSettingsView(plugin: string) {
  const schema = schemas.get(plugin);
  if (!schema) return null;
  const { json, keys, secrets } = described(schema);
  const values = Object.fromEntries(keys.filter((key) => !secrets.includes(key)).map((key) => [key, stored(plugin, key, false)]).filter(([, value]) => value !== undefined));
  const filled = Object.fromEntries(secrets.map((key) => [key, !!getSetting(keyOf(plugin, key))]));
  return { schema: json, values, secrets: filled };
}

export function savePluginSettings(plugin: string, given: Record<string, unknown>): { ok: true } | { problems: string[] } {
  const schema = schemas.get(plugin);
  if (!schema) return { problems: ['this plugin has no settings'] };
  const { keys, secrets } = described(schema);
  const kept = (key: string) => (secrets.includes(key) && (given[key] === undefined || given[key] === '') ? stored(plugin, key, true) : given[key]);
  const whole = Object.fromEntries(keys.map((key) => [key, kept(key)]).filter(([, value]) => value !== undefined && value !== ''));
  const checked = schema.safeParse(whole);
  if (!checked.success) return { problems: checked.error.issues.map((issue) => `${issue.path.join('.') || 'settings'}: ${issue.message}`) };
  for (const key of keys) {
    const value = (checked.data as Record<string, unknown>)[key];
    const secret = secrets.includes(key);
    setSetting(keyOf(plugin, key), value === undefined ? '' : secret ? seal(String(value)) : JSON.stringify(value));
  }
  return { ok: true };
}

export function readPluginSetting(plugin: string, key: string): unknown {
  const schema = schemas.get(plugin);
  if (!schema) return undefined;
  const secret = described(schema).secrets.includes(key);
  const value = stored(plugin, key, secret);
  if (value !== undefined) return value;
  const field = schema.shape[key];
  const fallback = field?.safeParse(undefined);
  return fallback?.success ? fallback.data : undefined;
}
