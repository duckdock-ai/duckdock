export interface FilePlace { path: string; from: number; to: number }
export const MAX_FOUND = 20;

const LINES = /(?::(\d+)(?:[-:](\d+))?|#L(\d+)(?:-L?(\d+))?)$/;
const CODE_CHARS = /[\s{}<>"'`;=|&*,]/;
const NAMED = /^(Makefile|Dockerfile|README|LICENSE|CHANGELOG|Procfile|Gemfile|Rakefile)$/;
const HAS_NAME = /[A-Za-z]/;
const NAME_WEIGHT = 2;
const START_WEIGHT = 3;
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

export function filePlace(ref: string | null | undefined): FilePlace | null {
  if (!ref) return null;
  const lines = LINES.exec(ref);
  const path = (lines ? ref.slice(0, lines.index) : ref).replace(/^\.\//, '');
  const from = Number(lines?.[1] ?? lines?.[3] ?? 0);
  const ranged = lines?.[3] !== undefined ? lines[4] : lines?.[0].includes('-') ? lines[2] : undefined;
  return { path, from, to: ranged ? Math.max(Number(ranged), from) : from };
}

export const fileRef = (path: string, from: number, to: number): string => (from ? `${path}:${from}${to > from ? `-${to}` : ''}` : path);

export function looksLikeFile(text: string): boolean {
  if (!text || CODE_CHARS.test(text) || SCHEME.test(text) || text.startsWith('//') || text.startsWith('\\\\')) return false;
  const path = filePlace(text)?.path ?? '';
  if (!path || path.endsWith('/')) return false;
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (NAMED.test(name)) return true;
  return HAS_NAME.test(path) && (path.includes('/') || /\.[A-Za-z0-9]{1,8}$/.test(name));
}

export function matchingFiles(files: readonly string[], asked: string): string[] {
  const path = asked.replace(/^\.\//, '').replace(/^\/+/, '');
  if (!path) return [];
  if (files.includes(path)) return [path];
  const tail = `/${path}`;
  return files.filter((file) => file.endsWith(tail)).slice(0, MAX_FOUND);
}

function score(file: string, words: string[]): number {
  const lower = file.toLowerCase();
  const name = lower.slice(lower.lastIndexOf('/') + 1);
  if (!words.every((word) => lower.includes(word))) return 0;
  const inName = words.filter((word) => name.includes(word)).length;
  const starts = words.some((word) => name.startsWith(word)) ? 1 : 0;
  return 1 + inName * NAME_WEIGHT + starts * START_WEIGHT + 1 / (1 + file.length);
}

export function foundFiles(files: readonly string[], query: string, limit = MAX_FOUND): string[] {
  const words = query.toLowerCase().split(/[\s/]+/).filter(Boolean);
  if (!words.length) return [];
  return files.map((file) => ({ file, rank: score(file, words) })).filter((one) => one.rank > 0).sort((a, b) => b.rank - a.rank || a.file.localeCompare(b.file)).slice(0, limit).map((one) => one.file);
}
