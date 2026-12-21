import { posix } from 'node:path';

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.d.ts'];
const SCRIPT_SUFFIX = /\.(m|c)?jsx?$/;
const RELATIVE = /^\.\.?(\/|$)/;

function candidates(base: string): string[] {
  const swapped = SCRIPT_SUFFIX.test(base) ? SOURCE_EXTENSIONS.map((extension) => base.replace(SCRIPT_SUFFIX, extension)) : [];
  return [base, ...swapped, ...SOURCE_EXTENSIONS.map((extension) => `${base}${extension}`), ...SOURCE_EXTENSIONS.map((extension) => `${base}/index${extension}`)];
}

export function resolveImport(fromFile: string, source: string, exists: (path: string) => boolean): string | null {
  if (!RELATIVE.test(source)) return null;
  const base = posix.normalize(posix.join(posix.dirname(fromFile), source));
  if (base.startsWith('..')) return null;
  return candidates(base).find(exists) ?? null;
}
