import { z } from 'zod';
import bundledCatalog from './catalog.json' with { type: 'json' };

const SHA256 = /^[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const SCHEMA_VERSION = 1;

const fileShape = z.strictObject({ path: z.string().min(1), size_bytes: z.number().int().positive(), sha256: z.string().regex(SHA256) });
const entryShape = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  license: z.string().min(1),
  license_url: z.url().startsWith('https://huggingface.co/'),
  license_open: z.boolean(),
  repo: z.string().min(1),
  revision: z.string().regex(COMMIT),
  quant: z.string().min(1),
  files: z.array(fileShape).min(1),
  architecture: z.string().min(1),
  native_window: z.number().int().positive(),
  full_layers: z.number().int().nonnegative(),
  swa_layers: z.number().int().nonnegative().default(0),
  swa_window: z.number().int().nonnegative().default(0),
  recurrent_layers: z.number().int().nonnegative().default(0),
  per_layer_f16: z.number().int().positive(),
  vocab: z.number().int().nonnegative(),
  moe: z.boolean().default(false),
  kv_q8: z.boolean().default(true),
  lazy_bytes: z.number().int().nonnegative().default(0),
  window_compute_bytes: z.number().int().nonnegative().default(0),
  min_engine: z.string().default(''),
  quality: z.number().int().nonnegative().default(0),
  decode_fraction: z.number().gt(0).max(1),
  recommend: z.boolean().default(true),
});
const catalogShape = z.strictObject({ schema_version: z.literal(SCHEMA_VERSION), models: z.array(entryShape).min(1) });

export type CatalogEntry = z.infer<typeof entryShape>;

export const LOCAL_CATALOG: readonly CatalogEntry[] = catalogShape.parse(bundledCatalog).models;

export const downloadBytes = (entry: CatalogEntry): number => entry.files.reduce((sum, file) => sum + file.size_bytes, 0);
