import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import { type Project, type Task } from '../platform/api';
import { filePlace, fileRef, type FilePlace } from '../platform/FileRef';
import { LessonStrip } from './LessonStrip';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { Pick } from '../platform/Pick';
import { pointAt } from '../platform/point';
import { ChangeList, ChangeView, useChanges } from './CodeChanges';
import { FileTabs, StatusBar } from './CodeChrome';
import { FileView } from './CodeFile';
import { CodeTree, parentsOf, useFolders, type Marks } from './CodeTree';
import { DraftsBar, keysOf, modeOf, useReviewing } from './Review';
import { MAC_KEYS } from '../platform/keys';
import { FileResults, FileSearchField, useFileQuery, useFileSearch, type FileQuery } from './FileSearch';
import { run, sourceInput, type ChangeMode, type Changes, type FileText, type Source } from './codeApi';

interface Read { key: string; file: FileText | null; problem: string }
function useFile(projectId: string, copy: string, path: string, stamp: number) {
  const key = `${projectId}\n${copy}\n${path}`;
  const [read, setRead] = useState<Read>({ key: '', file: null, problem: '' });
  useEffect(() => {
    if (!path) return;
    let alive = true;
    run<FileText>('project.file', { ...sourceInput({ projectId, copy }), path })
      .then((file) => { if (alive) setRead({ key, file, problem: '' }); })
      .catch((e: Error) => { if (alive) setRead({ key, file: null, problem: e.message }); });
    return () => { alive = false; };
  }, [projectId, copy, path, key, stamp]);
  return read.key === key ? read : { file: null, problem: '' };
}

interface Props { project: Project; tasks: Task[]; file: string | null; onFile: (file: string | null) => void; copy: string; onCopy: (copy: string) => void; notify: (m: string) => void }
export function CodePage(props: Props) {
  const finding = useFileQuery();
  const opened = useOpened(`${props.project.id}:${props.copy}`, filePlace(props.file)?.path ?? '');
  return <Browser key={props.copy} {...props} finding={finding} opened={opened} />;
}

const OPENED_KEY = 'duckdock.opened.';
const TREE_KEY = 'duckdock.codeTree';
const MAX_OPENED = 8;
function useOpened(scope: string, current: string) {
  const key = OPENED_KEY + scope;
  const [files, setFiles] = useState<string[]>(() => { try { const kept: unknown = JSON.parse(sessionStorage.getItem(key) ?? '[]'); return Array.isArray(kept) ? kept.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } });
  if (current && !files.includes(current)) setFiles([...files, current].slice(-MAX_OPENED));
  useEffect(() => { sessionStorage.setItem(key, JSON.stringify(files)); }, [key, files]);
  return { files, close: (path: string) => { setFiles(files.filter((x) => x !== path)); return files[files.indexOf(path) + 1] ?? files[files.indexOf(path) - 1] ?? null; } };
}
type Opened = ReturnType<typeof useOpened>;

type Tab = 'files' | 'changes';
function marksOf(changes: Changes | null): Marks {
  const found: Marks = new Map();
  for (const changed of changes?.files ?? []) { found.set(changed.path, changed.status); parentsOf(changed.path).forEach((folder) => found.set(folder, 'inside')); }
  return found;
}

interface SideProps {
  project: Project; copies: Task[]; copy: string; onCopy: (copy: string) => void; changes: Changes | null; tab: Tab; onTab: (tab: Tab) => void;
  mode: ChangeMode; onMode: (mode: ChangeMode) => void; onRefresh: () => void; onHide: () => void; search: ReactNode; seeking: boolean; children: ReactNode;
}
function CodeSide({ project, copies, copy, onCopy, changes, tab, onTab, mode, onMode, onRefresh, onHide, search, seeking, children }: SideProps) {
  const t = useT();
  const count = changes?.files.length ?? 0;
  return (
    <aside className="code-side">
      <div className="code-side-head">
        <button type="button" className="icon-btn tip start code-side-toggle" aria-label={t.code.hideTree} onClick={onHide}><NavIcon name="rail" /></button>
        <Pick compact variant="ghost" label={t.code.source} value={copy} options={[{ value: '', label: t.code.projectFolder }, ...copies.map((x) => ({ value: x.id, label: t.code.copyOf(x.title) }))]} onChange={onCopy} />
        <button type="button" className="icon-btn tip" aria-label={t.code.refresh} onClick={onRefresh}><NavIcon name="history" /></button>
      </div>
      {changes?.branch && <div className="code-side-branch" title={t.code.onBranch(changes.branch, changes.base)}><NavIcon name="stepMerge" /><span>{changes.branch}</span>{changes.branch !== changes.base && <small>← {changes.base}</small>}</div>}
      <div className="code-side-tools">
        {search}
        {!seeking && (
          <SegmentedControl size="sm" layout="fill" label={t.code.tab} value={tab} onChange={(next) => onTab(next === 'changes' ? 'changes' : 'files')}>
            <SegmentedControlItem value="files" label={t.code.files} />
            <SegmentedControlItem value="changes" label={count ? `${t.code.changes} ${count}` : t.code.changes} />
          </SegmentedControl>
        )}
        {tab === 'changes' && !seeking && (
          <SegmentedControl size="sm" layout="fill" label={t.code.compare} value={mode} onChange={(next) => onMode(modeOf(next))}>
            <SegmentedControlItem value="working" label={t.code.modeWorkingShort} />
            <SegmentedControlItem value="branch" label={t.code.modeBranchShort(changes?.base ?? project.base_branch)} />
            {copy && <SegmentedControlItem value="step" label={t.code.modeStep} />}
          </SegmentedControl>
        )}
      </div>
      <div className="code-tree" role={seeking ? 'listbox' : undefined} aria-label={seeking ? t.code.findFile : t.code.tab}>{children}</div>
    </aside>
  );
}

function Welcome() {
  const t = useT();
  return (
    <div className="code-welcome">
      <span className="code-welcome-icon"><NavIcon name="code" /></span>
      <Text weight="semibold">{t.code.welcomeTitle}</Text>
      <Text type="supporting" color="secondary">{t.code.pick}</Text>
      <Text type="supporting" color="secondary">{t.code.welcomeKeys(MAC_KEYS)}</Text>
    </div>
  );
}

interface ReadProps { read: FileText | null; problem: string; place: FilePlace; changed: boolean; onAsk: (from: number, to: number) => void; onChanges: () => void; onFolder: (folder: string) => void }
function ReadFile({ read, problem, place, changed, onAsk, onChanges, onFolder }: ReadProps) {
  if (problem) return <div className="code-note"><Text color="secondary">{problem}</Text></div>;
  return read ? <FileView file={read} place={place} changed={changed} onAsk={onAsk} onChanges={onChanges} onFolder={onFolder} /> : null;
}

interface MainProps {
  place: FilePlace; diffing: boolean; source: Source; mode: ChangeMode; stamp: number; review: ReturnType<typeof useReviewing>; opened: Opened; facts: FileText | null; back: string; side: ReactNode; onFind: () => void;
  onFile: (file: string | null) => void; onFolder: (folder: string) => void; onDiffing: (diffing: boolean) => void; onAsk: (from: number, to: number) => void; notify: (m: string) => void; children: ReactNode;
}
function CodeMain({ place, diffing, source, mode, stamp, review, opened, facts, back, side, onFind, onFile, onFolder, onDiffing, onAsk, notify, children }: MainProps) {
  const closeTab = (path: string) => { const next = opened.close(path); if (path === place.path) onFile(next); };
  return (
    <section className="code-file">
      <FileTabs files={opened.files} active={place.path} onPick={(path) => onFile(path)} onClose={closeTab} onFind={onFind} side={side} />
      {place.path ? <button type="button" className="code-back" onClick={() => onFile(null)}><NavIcon name="prev" />{back}</button> : <Welcome />}
      {place.path && diffing && <ChangeView source={source} mode={mode} path={place.path} stamp={stamp} onFolder={onFolder} onOpen={() => onDiffing(false)} onAsk={review.send ? undefined : () => onAsk(0, 0)} step={review.step} seen={review.seen} findings={review.shownFindings} drafts={review.send ? review.drafts : undefined} />}
      {review.send && <DraftsBar drafts={review.drafts} onSend={review.send} notify={notify} />}
      {place.path && !diffing && children}
      <StatusBar path={place.path} lines={diffing ? undefined : facts?.lines} size={diffing ? undefined : facts?.size} />
    </section>
  );
}

function Browser({ project, tasks, file, onFile, notify, copy, onCopy, finding, opened }: Props & { finding: FileQuery; opened: Opened }) {
  const t = useT();
  const place = filePlace(file) ?? { path: '', from: 0, to: 0 };
  const source = useMemo(() => ({ projectId: project.id, copy }), [project.id, copy]);
  const [tab, setTab] = useState<Tab>('files');
  const [mode, setMode] = useState<ChangeMode>(copy ? 'branch' : 'working');
  const [diffing, setDiffing] = useState(false);
  const [stamp, setStamp] = useState(0);
  const { folders, open, seeded, shown, load, reveal, reload } = useFolders(project.id, copy, notify);
  const { changes } = useChanges(source, mode, stamp);
  const { file: read, problem } = useFile(project.id, copy, diffing ? '' : place.path, stamp);
  useEffect(() => { if (place.path) reveal(parentsOf(place.path)); }, [place.path, reveal]);
  const marks = useMemo(() => marksOf(changes), [changes]);
  const copies = tasks.filter((x) => x.project_id === project.id && x.worktree && !x.archived);
  const ask = (from: number, to: number) => pointAt(from ? { kind: 'code', id: `:${fileRef(place.path, from, to)}`, title: fileRef(place.path, from, to) } : { kind: 'file', id: place.path, title: place.path });
  const show = (path: string, asChange: boolean) => { setDiffing(asChange); onFile(path); };
  const seek = useFileSearch(finding, (path) => show(path, false));
  const review = useReviewing({ source, mode, owner: tasks.find((x) => x.id === copy), files: changes?.files ?? [], picked: place.path, onPick: (path) => show(path, true) });
  const search = <FileSearchField value={seek.query} onChange={seek.change} field={seek.field} onKey={seek.onKey} />;
  const [hidden, setHidden] = useState(() => localStorage.getItem(TREE_KEY) === 'off');
  const hide = (off: boolean) => { localStorage.setItem(TREE_KEY, off ? 'off' : 'on'); setHidden(off); };
  const onFolder = (folder: string) => { hide(false); setTab('files'); seek.change(''); reveal([...parentsOf(folder), folder]); };
  return (
    <div className={`code-page${place.path ? ' has-file' : ''}${hidden ? ' no-tree' : ''}`} onKeyDown={diffing ? keysOf(review.step) : undefined}>
      <CodeSide project={project} copies={copies} copy={copy} onCopy={onCopy} changes={changes} tab={tab} onTab={setTab} mode={mode} onMode={setMode} onRefresh={() => { setStamp((n) => n + 1); reload(); }} onHide={() => hide(true)} search={search} seeking={!!seek.query}>
        {seek.query && <FileResults source={source} query={seek.query} picked={place.path} at={seek.at} onPick={seek.pick} notify={notify} onFound={seek.onFound} />}
        {!seek.query && (tab === 'files'
          ? <CodeTree folders={folders} open={open} seeded={seeded} picked={place.path} marks={marks} onShown={shown} onNeed={load} onPick={(path) => show(path, false)} />
          : <ChangeList changes={changes} picked={place.path} onPick={(path) => show(path, true)} isSeen={review.isSeen} noted={review.noted} />)}
      </CodeSide>
      <CodeMain place={place} diffing={diffing} source={source} mode={mode} stamp={stamp} review={review} opened={opened} facts={read} back={tab === 'files' ? t.code.files : t.code.changes} side={hidden && <button type="button" className="icon-btn tip start code-side-toggle" aria-label={t.code.showTree} onClick={() => hide(false)}><NavIcon name="rail" /></button>} onFind={() => { hide(false); seek.field.current?.focus(); }} onFile={onFile} onFolder={onFolder} onDiffing={setDiffing} onAsk={ask} notify={notify}>
        <LessonStrip projectId={project.id} path={place.path} at={place.from} onLines={(from, to) => onFile(fileRef(place.path, from, to))} />
        <ReadFile read={read} problem={problem} place={place} changed={marks.has(place.path)} onAsk={ask} onChanges={() => setDiffing(true)} onFolder={onFolder} />
      </CodeMain>
    </div>
  );
}
