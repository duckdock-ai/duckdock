import { z } from 'zod';
import bundledCatalog from './modelCatalog.json' with { type: 'json' };
import { parseJson, readJson } from '../platform/stored.js';

export const CATALOG_PROVIDERS = ['anthropic', 'openai', 'openrouter', 'deepseek', 'zai', 'moonshotai', 'lmstudio', 'groq', 'mistral', 'google', 'azure'] as const;
export type CatalogProvider = (typeof CATALOG_PROVIDERS)[number];
export const MODELS_DEV_URL = 'https://models.dev/api.json';

const reasoningShape = z.object({ efforts: z.array(z.string()).optional(), budget: z.boolean().optional(), toggle: z.boolean().optional() });
const costShape = z.object({ input: z.number(), output: z.number(), cache_read: z.number().optional(), cache_write: z.number().optional() });
const modelShape = z.object({ context: z.number().optional(), output: z.number().optional(), reasoning: reasoningShape.nullable(), cost: costShape.optional() });
const catalogShape = z.record(z.string(), z.record(z.string(), modelShape));
export type Reasoning = z.infer<typeof reasoningShape>;
export type CatalogModel = z.infer<typeof modelShape>;
export type CatalogCost = z.infer<typeof costShape>;
export type Catalog = z.infer<typeof catalogShape>;

const CATALOG: Catalog = catalogShape.parse(bundledCatalog);

const HOSTS: [RegExp, CatalogProvider][] = [
  [/(^|\.)anthropic\.com$/, 'anthropic'],
  [/(^|\.)openai\.com$/, 'openai'],
  [/(^|\.)openrouter\.ai$/, 'openrouter'],
  [/(^|\.)deepseek\.com$/, 'deepseek'],
  [/(^|\.)z\.ai$/, 'zai'],
  [/(^|\.)moonshot\.(ai|cn)$/, 'moonshotai'],
  [/(^|\.)groq\.com$/, 'groq'],
  [/(^|\.)mistral\.ai$/, 'mistral'],
  [/^generativelanguage\.googleapis\.com$/, 'google'],
  [/\.(openai\.azure|cognitiveservices\.azure|services\.ai\.azure)\.com$/, 'azure'],
];

export const providerAt = (baseUrl: string): CatalogProvider | null => {
  const host = URL.parse(baseUrl)?.hostname ?? '';
  return HOSTS.find(([pattern]) => pattern.test(host))?.[1] ?? null;
};

const namesOf = (model: string): string[] => {
  const bare = model.toLowerCase().replace(/:[a-z]+$/, '');
  const tail = bare.slice(bare.lastIndexOf('/') + 1);
  return [...new Set([model, bare, tail, tail.replaceAll('.', '-')])];
};

export function catalogModel(provider: CatalogProvider | null, model: string, catalog: Catalog = CATALOG): CatalogModel | undefined {
  const names = namesOf(model);
  const own = provider ? catalog[provider] : undefined;
  const lists = [own, ...Object.values(catalog)].filter((list) => list !== undefined);
  for (const name of names) for (const list of lists) { const found = list[name]; if (found) return found; }
  return undefined;
}

const sourceOption = z.object({ type: z.string(), values: z.array(z.string().nullable()).optional() });
const sourceModel = z.object({
  reasoning: z.boolean().optional(),
  reasoning_options: z.array(sourceOption).optional(),
  limit: z.object({ context: z.number().optional(), output: z.number().optional() }).optional(),
  cost: z.object({ input: z.number(), output: z.number(), cache_read: z.number().optional(), cache_write: z.number().optional() }).optional(),
});
const sourceCatalog = z.record(z.string(), z.object({ models: z.record(z.string(), z.unknown()) }));
const NOT_EFFORTS = new Set(['none', 'default']);

function reasoningOf(model: z.infer<typeof sourceModel>): Reasoning | null {
  if (!model.reasoning) return null;
  const options = model.reasoning_options ?? [];
  const efforts = options.find((o) => o.type === 'effort')?.values?.flatMap((v) => (v && !NOT_EFFORTS.has(v) ? [v] : []));
  return {
    ...(efforts?.length ? { efforts } : {}),
    ...(options.some((o) => o.type === 'budget_tokens') ? { budget: true } : {}),
    ...(options.some((o) => o.type === 'toggle') ? { toggle: true } : {}),
  };
}

function costOf(cost: CatalogCost): CatalogCost {
  return { input: cost.input, output: cost.output, ...(cost.cache_read !== undefined ? { cache_read: cost.cache_read } : {}), ...(cost.cache_write !== undefined ? { cache_write: cost.cache_write } : {}) };
}

export const catalogLists = (catalog: Catalog = CATALOG): Record<string, CatalogModel>[] => Object.values(catalog);

export function catalogFromModelsDev(raw: string): Catalog {
  const source = parseJson(raw, sourceCatalog);
  return Object.fromEntries(CATALOG_PROVIDERS.flatMap((provider) => {
    const models = source[provider]?.models;
    if (!models) return [];
    const entries = Object.entries(models).flatMap(([id, value]): [string, CatalogModel][] => {
      const model = readJson(value, sourceModel);
      if (!model) return [];
      return [[id, { ...(model.limit?.context ? { context: model.limit.context } : {}), ...(model.limit?.output ? { output: model.limit.output } : {}), reasoning: reasoningOf(model), ...(model.cost ? { cost: costOf(model.cost) } : {}) }]];
    });
    return [[provider, Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b)))]];
  }));
}
