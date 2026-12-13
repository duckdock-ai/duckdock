const SOURCE_ROOT = 'src';
export const WHOLE = '·';
const JOIN = '/';

export function areaOf(path: string): { id: string; group: string; name: string } {
  const parts = path.split(JOIN);
  const folders = parts.slice(0, -1);
  const at = folders.indexOf(SOURCE_ROOT);
  const group = (at >= 0 ? folders.slice(0, at) : folders.slice(0, 1)).join(JOIN) || WHOLE;
  const name = folders[at >= 0 ? at + 1 : 1] ?? WHOLE;
  return { id: `${group}${JOIN}${name}`, group, name };
}
