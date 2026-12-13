import type { ReactNode } from 'react';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import { useT } from '../platform/i18n';
import { NavIcon, type IconName } from '../platform/icons';

const CODE_FILES = new Set(['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'go', 'rs', 'rb', 'java', 'kt', 'swift', 'c', 'h', 'cpp', 'cs', 'php', 'sh', 'css', 'scss', 'html', 'vue', 'svelte', 'sql', 'lua', 'zig']);
const DATA_FILES = new Set(['json', 'yaml', 'yml', 'toml', 'xml', 'lock', 'ini', 'env']);
const IMAGE_FILES = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico', 'avif']);
const TEXT_FILES = new Set(['md', 'mdx', 'txt', 'rst', 'adoc']);
const LANGUAGES: Record<string, string> = {
  ts: 'TypeScript', tsx: 'TypeScript JSX', js: 'JavaScript', jsx: 'JavaScript JSX', mjs: 'JavaScript', cjs: 'JavaScript', py: 'Python', go: 'Go', rs: 'Rust', rb: 'Ruby',
  java: 'Java', kt: 'Kotlin', swift: 'Swift', c: 'C', h: 'C', cpp: 'C++', cs: 'C#', php: 'PHP', sh: 'Shell', css: 'CSS', scss: 'SCSS', html: 'HTML', vue: 'Vue',
  svelte: 'Svelte', sql: 'SQL', lua: 'Lua', zig: 'Zig', json: 'JSON', yaml: 'YAML', yml: 'YAML', toml: 'TOML', xml: 'XML', md: 'Markdown', mdx: 'MDX', txt: 'Text',
};
const KIB = 1024;

export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const extensionOf = (path: string) => { const name = nameOf(path); const dot = name.lastIndexOf('.'); return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''; };
export const languageOf = (path: string): string => LANGUAGES[extensionOf(path)] ?? '';
export const sizeText = (bytes: number) => (bytes < KIB ? `${bytes} B` : bytes < KIB * KIB ? `${(bytes / KIB).toFixed(1)} KB` : `${(bytes / KIB / KIB).toFixed(1)} MB`);

function glyphOf(path: string): IconName {
  const extension = extensionOf(path);
  if (CODE_FILES.has(extension)) return 'fileCode';
  if (DATA_FILES.has(extension)) return 'fileData';
  if (IMAGE_FILES.has(extension)) return 'fileImage';
  if (TEXT_FILES.has(extension)) return 'fileText';
  return 'file';
}

const TEXT_GLYPHS: Record<string, string> = { md: 'M↓', mdx: 'M↓', json: '{}' };

export function FileGlyph({ path }: { path: string }) {
  const word = TEXT_GLYPHS[extensionOf(path)];
  if (word) return <span className="code-glyph word" aria-hidden="true">{word}</span>;
  return <span className={`code-glyph ${glyphOf(path)}`} aria-hidden="true"><NavIcon name={glyphOf(path)} /></span>;
}

export function FolderGlyph({ open }: { open: boolean }) {
  return <span className="code-glyph folder" aria-hidden="true"><NavIcon name={open ? 'folderOpen' : 'folder'} /></span>;
}

interface CrumbsProps { path: string; onFolder?: ((folder: string) => void) | undefined; lead?: ReactNode; children?: ReactNode }
export function FileCrumbs({ path, onFolder, lead, children }: CrumbsProps) {
  const cut = path.lastIndexOf('/');
  const folder = cut > 0 ? path.slice(0, cut) : '';
  return (
    <header className="code-head">
      {lead}
      <span className="code-title" title={path}>
        <Text weight="medium">{nameOf(path)}</Text>
        {folder && (onFolder ? <button type="button" className="code-folder" onClick={() => onFolder(folder)}>{folder}</button> : <span className="code-folder">{folder}</span>)}
      </span>
      <span className="code-head-actions">{children}</span>
    </header>
  );
}

export type Showing = 'file' | 'changes';
export function ShowSwitch({ value, onChange }: { value: Showing; onChange: (value: Showing) => void }) {
  const t = useT();
  return (
    <SegmentedControl size="sm" label={t.code.showAs} value={value} onChange={(next) => onChange(next === 'changes' ? 'changes' : 'file')}>
      <SegmentedControlItem value="file" label={t.code.showFile} icon={<NavIcon name="fileCode" />} />
      <SegmentedControlItem value="changes" label={t.code.changes} icon={<NavIcon name="stepReview" />} />
    </SegmentedControl>
  );
}

export function IconAction({ icon, label, onClick, isOn }: { icon: IconName; label: string; onClick: () => void; isOn?: boolean }) {
  return <button type="button" className={`icon-btn tip code-action${isOn ? ' on' : ''}`} aria-label={label} aria-pressed={isOn} onClick={onClick}><NavIcon name={icon} /></button>;
}

interface TabsProps { files: string[]; active: string; onPick: (path: string) => void; onClose: (path: string) => void; onFind: () => void; side: ReactNode }
export function FileTabs({ files, active, onPick, onClose, onFind, side }: TabsProps) {
  const t = useT();
  return (
    <div className="code-tabs-open" role="tablist" aria-label={t.code.openFiles}>
      {side}
      {files.map((path) => (
        <div key={path} role="tab" aria-selected={path === active} className={`code-tab${path === active ? ' on' : ''}`} title={path}>
          <button type="button" className="code-tab-name" onClick={() => onPick(path)}><FileGlyph path={path} />{nameOf(path)}</button>
          <button type="button" className="code-tab-close" aria-label={t.code.closeFile(nameOf(path))} onClick={() => onClose(path)}><NavIcon name="close" /></button>
        </div>
      ))}
      <button type="button" className="icon-btn tip start code-tab-add" aria-label={t.code.findFile} onClick={onFind}><NavIcon name="plus" /></button>
    </div>
  );
}

interface StatusProps { path: string; lines?: number | undefined; size?: number | undefined }
export function StatusBar({ path, lines, size }: StatusProps) {
  const t = useT();
  if (!path) return null;
  return (
    <footer className="code-status">
      <span className="code-status-fill" />
      {path && lines !== undefined && <span className="code-status-item">{t.code.linesCount(lines)}</span>}
      {path && size !== undefined && <span className="code-status-item">{sizeText(size)}</span>}
      {path && languageOf(path) && <span className="code-status-item">{languageOf(path)}</span>}
      <span className="code-status-item">{t.code.readOnly}</span>
    </footer>
  );
}
