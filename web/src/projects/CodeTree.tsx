import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { TreeList } from '@astryxdesign/core/TreeList';
import type { TreeListItemData } from '@astryxdesign/core/TreeList';
import { useT } from '../platform/i18n';
import { FileGlyph, FolderGlyph } from './CodeChrome';
import { run, sourceInput, type ChangeKind, type Folder } from './codeApi';

export type Folders = Record<string, Folder>;
export type Marks = Map<string, ChangeKind | 'inside'>;
export const TOP = '';
const LETTERS: Record<ChangeKind, string> = { added: 'A', modified: 'M', deleted: 'D' };
export const parentsOf = (path: string) => path.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'));

export function useFolders(projectId: string, copy: string, notify: (m: string) => void) {
  const [folders, setFolders] = useState<Folders>({});
  const [open, setOpen] = useState<string[]>([]);
  const [seeded, setSeeded] = useState(0);
  const load = useCallback((path: string) => run<Folder>('project.files', { ...sourceInput({ projectId, copy }), path })
    .then((folder) => setFolders((was) => ({ ...was, [path]: folder })))
    .catch((e: Error) => notify(e.message)), [projectId, copy, notify]);
  useEffect(() => { void load(TOP); }, [load]);
  const reveal = useCallback((paths: string[]) => { setOpen((was) => [...new Set([...was, ...paths])]); setSeeded((n) => n + 1); }, []);
  const shown = useCallback((path: string, isShown: boolean) => setOpen((was) => (isShown ? (was.includes(path) ? was : [...was, path]) : was.filter((x) => x !== path))), []);
  const reload = useCallback(() => { void load(TOP); open.forEach((path) => { void load(path); }); }, [load, open]);
  return { folders, open, seeded, shown, load, reveal, reload };
}

function Mark({ mark }: { mark: ChangeKind | 'inside' | undefined }) {
  const t = useT();
  if (!mark) return null;
  if (mark === 'inside') return <span className="tree-mark inside" title={t.code.hasChanges} />;
  return <span className={`tree-mark ${mark}`} title={t.code.kinds[mark]}>{LETTERS[mark]}</span>;
}

function ShownWith({ path, onShown, children }: { path: string; onShown: (path: string, isShown: boolean) => void; children: ReactNode }) {
  useEffect(() => { onShown(path, true); return () => onShown(path, false); }, [path, onShown]);
  return children;
}

function Waiting({ path, onNeed, children }: { path: string; onNeed: (path: string) => void; children: ReactNode }) {
  useEffect(() => { onNeed(path); }, [path, onNeed]);
  return children;
}

interface TreeProps { folders: Folders; open: string[]; seeded: number; picked: string; marks: Marks; onShown: (path: string, isShown: boolean) => void; onNeed: (path: string) => void; onPick: (path: string) => void }
function itemsOf(path: string, props: TreeProps, words: { waiting: string; empty: string }): TreeListItemData[] {
  const folder = props.folders[path];
  const tracked = (label: ReactNode) => (path === TOP ? label : <ShownWith path={path} onShown={props.onShown}>{label}</ShownWith>);
  if (!folder) return [{ id: `${path}/…`, label: tracked(<Waiting path={path} onNeed={props.onNeed}><Text type="supporting" color="secondary">{words.waiting}</Text></Waiting>), isDisabled: true }];
  if (!folder.entries.length) return [{ id: `${path}/∅`, label: tracked(<Text type="supporting" color="secondary">{words.empty}</Text>), isDisabled: true }];
  return folder.entries.map((entry, i): TreeListItemData => {
    const mark = <Mark mark={props.marks.get(entry.path)} />;
    const changed = props.marks.has(entry.path) ? ` changed ${props.marks.get(entry.path)}` : '';
    const label = i === 0 ? tracked(entry.name) : entry.name;
    if (!entry.dir) return { id: entry.path, label, className: `tree-file${changed}`, isSelected: entry.path === props.picked, startContent: <FileGlyph path={entry.path} />, endContent: mark, onClick: () => props.onPick(entry.path) };
    const isOpen = props.open.includes(entry.path);
    return { id: entry.path, label, className: `tree-folder${changed}`, isExpanded: isOpen, startContent: <FolderGlyph open={isOpen} />, endContent: mark, children: itemsOf(entry.path, props, words) };
  });
}

export function CodeTree(props: TreeProps) {
  const t = useT();
  const top = props.folders[TOP];
  if (!top) return <div className="code-note"><Text type="supporting" color="secondary">{t.common.loading}</Text></div>;
  return (
    <>
      <TreeList key={props.seeded} density="balanced" variant="noGuides" items={itemsOf(TOP, props, { waiting: t.common.loading, empty: t.code.folderEmpty })} />
      {top.cut && <Text type="supporting" color="secondary">{t.code.folderCut}</Text>}
    </>
  );
}
