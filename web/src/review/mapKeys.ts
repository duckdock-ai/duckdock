export type MapAct = 'find' | 'clear' | 'areas' | 'files' | 'all' | 'changed' | 'path' | 'impact' | 'tour' | 'next' | 'prev';
export const MAP_SHORTCUTS: { key: string; combo: string; act: MapAct }[] = [
  { key: '/', combo: '/', act: 'find' }, { key: 'Escape', combo: 'esc', act: 'clear' },
  { key: '1', combo: '1', act: 'areas' }, { key: '2', combo: '2', act: 'files' }, { key: '3', combo: '3', act: 'all' },
  { key: 'd', combo: 'd', act: 'changed' }, { key: 'p', combo: 'p', act: 'path' }, { key: 'i', combo: 'i', act: 'impact' },
  { key: 't', combo: 't', act: 'tour' }, { key: 'ArrowRight', combo: 'right', act: 'next' }, { key: 'ArrowLeft', combo: 'left', act: 'prev' },
];

export interface MapPress { key: string; taken: boolean; withModifier: boolean; typing: boolean; inside: boolean }
export function mapActOf(press: MapPress): MapAct | null {
  const shortcut = MAP_SHORTCUTS.find((one) => one.key === press.key);
  if (!shortcut || press.taken || !press.inside || press.withModifier) return null;
  return press.typing && shortcut.act !== 'clear' ? null : shortcut.act;
}

export interface MapMarks { query: string; group: string | null; lens: boolean; picked: string | null }
export const hasMarks = (marks: MapMarks): boolean => marks.query.trim() !== '' || marks.group !== null || marks.lens || marks.picked !== null;
