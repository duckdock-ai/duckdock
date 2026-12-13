import { z } from 'zod';
import { listOf, readJson } from '../platform/stored.js';

export function skillNames(raw: unknown): string[] {
  return [...new Set(readJson(raw, listOf(z.string()), []).map((x) => x.trim()).filter(Boolean))];
}
