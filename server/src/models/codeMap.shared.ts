const SOURCE_ROOT = 'src';
export const WHOLE = '·';
const JOIN = '/';

export interface AreaWords { project: string; rootFiles: string }
export function areaTitle(id: string, words: AreaWords): string {
  const cut = id.lastIndexOf(JOIN);
  const group = cut < 0 ? WHOLE : id.slice(0, cut);
  const name = cut < 0 ? id : id.slice(cut + 1);
  if (name !== WHOLE) return group === WHOLE ? name : `${group}${JOIN}${name}`;
  return group === WHOLE ? `${words.project} · ${words.rootFiles}` : `${group} · ${words.rootFiles}`;
}

export function areaOf(path: string): { id: string; group: string; name: string } {
  const parts = path.split(JOIN);
  const folders = parts.slice(0, -1);
  const at = folders.indexOf(SOURCE_ROOT);
  const group = (at >= 0 ? folders.slice(0, at) : folders.slice(0, 1)).join(JOIN) || WHOLE;
  const name = folders[at >= 0 ? at + 1 : 1] ?? WHOLE;
  return { id: `${group}${JOIN}${name}`, group, name };
}
