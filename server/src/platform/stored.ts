import { z } from 'zod';

export function readJson<T>(raw: unknown, schema: z.ZodType<T>): T | undefined;
export function readJson<T>(raw: unknown, schema: z.ZodType<T>, fallback: NoInfer<T>): T;
export function readJson<T>(raw: unknown, schema: z.ZodType<T>, fallback?: T): T | undefined {
  let value = raw;
  if (typeof raw === 'string') {
    if (!raw) return fallback;
    try { value = JSON.parse(raw); } catch { return fallback; }
  }
  const read = schema.safeParse(value);
  return read.success ? read.data : fallback;
}

export const parseJson = <T>(raw: string, schema: z.ZodType<T>): T => schema.parse(JSON.parse(raw));
export const jsonNode = z.record(z.string(), z.unknown());

export const listOf = <T>(item: z.ZodType<T>, limit = Infinity) => z.array(z.unknown()).transform((list) => list.slice(0, limit).flatMap((x): T[] => {
  const read = item.safeParse(x);
  return read.success ? [read.data] : [];
}));
