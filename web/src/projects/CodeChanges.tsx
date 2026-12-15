import { useEffect, useState } from 'react';
import { MultiFileDiff } from '@pierre/diffs/react';
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { FileCrumbs, FileGlyph, IconAction, ShowSwitch } from './CodeChrome';
import { Text } from '@astryxdesign/core/Text';
import { useT } from '../platform/i18n';
import { useDark } from '../platform/theme';
import { NavIcon } from '../platform/icons';
import type { Draft, Drafts } from './reviewState';
import type { DiffLineAnnotation, SelectedLineRange } from '@pierre/diffs';
import { CODE_LOOK, CODE_THEMES, run, type Finding, sourceInput, type ChangeMode, type ChangedFile, type Changes, type FileChange, type Source } from './codeApi';

const STYLE_KEY = 'duckdock.diffStyle';
type DiffStyle = 'unified' | 'split';
const LETTERS: Record<ChangedFile['status'], string> = { added: 'A', modified: 'M', deleted: 'D' };

interface Loaded { key: string; changes: Changes | null; problem: string }
export function useChanges(source: Source | null, mode: ChangeMode, stamp: number | string) {
  const projectId = source?.projectId ?? '';
  const copy = source?.copy ?? '';
  const key = source ? `${projectId}\n${copy}\n${mode}` : '';
  const [loaded, setLoaded] = useState<Loaded>({ key: '', changes: null, problem: '' });
  useEffect(() => {
    if (!key) return undefined;
    let alive = true;
    run<Changes>('project.changes', { ...sourceInput({ projectId, copy }), mode })
      .then((changes) => { if (alive) setLoaded({ key, changes, problem: '' }); })
      .catch((e: Error) => { if (alive) setLoaded({ key, changes: null, problem: e.message }); });
    return () => { alive = false; };
  }, [projectId, copy, mode, key, stamp]);
  return loaded.key === key ? loaded : { changes: null, problem: '' };
}

interface ListProps { changes: Changes | null; picked: string; onPick: (path: string) => void; isSeen?: ((file: ChangedFile) => boolean) | undefined; noted?: ((path: string) => number) | undefined }
export function ChangeList({ changes, picked, onPick, isSeen, noted }: ListProps) {
  const t = useT();
  if (!changes) return <div className="code-note"><Text type="supporting" color="secondary">{t.common.loading}</Text></div>;
  if (!changes.files.length) return <div className="code-note"><Text type="supporting" color="secondary">{t.code.noChanges}</Text></div>;
  return (
    <>
      {changes.files.map((file) => {
        const slash = file.path.lastIndexOf('/');
        return (
          <button type="button" key={file.path} className={`code-row change${file.path === picked ? ' active' : ''}${isSeen?.(file) ? ' seen' : ''}`} title={file.path} onClick={() => onPick(file.path)}>
            <FileGlyph path={file.path} />
            <span className="change-name"><span>{file.path.slice(slash + 1)}</span>{slash > 0 && <small>{file.path.slice(0, slash)}</small>}</span>
            {(noted?.(file.path) ?? 0) > 0 && <span className="change-noted" title={t.code.findings(noted?.(file.path) ?? 0)}>{noted?.(file.path)}</span>}
            {isSeen?.(file) && <span className="change-seen" title={t.code.viewed}><NavIcon name="check" /></span>}
            <span className="change-count">{file.additions > 0 && <span className="plus">+{file.additions}</span>}{file.deletions > 0 && <span className="minus">−{file.deletions}</span>}</span>
            <span className={`tree-mark ${file.status}`} title={t.code.kinds[file.status]}>{LETTERS[file.status]}</span>
          </button>
        );
      })}
      {changes.cut && <Text type="supporting" color="secondary">{t.code.changesCut}</Text>}
    </>
  );
}

interface Read { key: string; change: FileChange | null; problem: string }
function useChange(source: Source, mode: ChangeMode, path: string, stamp: number | string) {
  const key = `${source.projectId}\n${source.copy}\n${mode}\n${path}`;
  const [read, setRead] = useState<Read>({ key: '', change: null, problem: '' });
  useEffect(() => {
    let alive = true;
    run<FileChange>('project.change', { ...sourceInput({ projectId: source.projectId, copy: source.copy }), mode, path })
      .then((change) => { if (alive) setRead({ key, change, problem: '' }); })
      .catch((e: Error) => { if (alive) setRead({ key, change: null, problem: e.message }); });
    return () => { alive = false; };
  }, [source.projectId, source.copy, mode, path, key, stamp]);
  return read.key === key ? read : { change: null, problem: '' };
}

export interface Step { at: number; count: number; onStep: (by: number) => void }
export interface Seen { on: boolean; onToggle: () => void }
interface Lines { from: number; to: number; before: boolean }

interface HeadProps { path: string; style: DiffStyle; onStyle: (style: DiffStyle) => void; whole: boolean; onWhole: (whole: boolean) => void; step?: Step | undefined; seen?: Seen | undefined; onOpen?: (() => void) | undefined; onAsk?: (() => void) | undefined; onFolder?: ((folder: string) => void) | undefined }
function ChangeHead({ path, style, onStyle, whole, onWhole, step, seen, onOpen, onAsk, onFolder }: HeadProps) {
  const t = useT();
  const lead = step && (
    <span className="code-review-step">
      <button type="button" className="icon-btn tip start" aria-label={t.code.previousFile} disabled={step.count < 2} onClick={() => step.onStep(-1)}><NavIcon name="prev" /></button>
      <span className="code-review-count">{t.code.fileOf(step.at + 1, step.count)}</span>
      <button type="button" className="icon-btn tip start" aria-label={t.code.nextFile} disabled={step.count < 2} onClick={() => step.onStep(1)}><NavIcon name="next" /></button>
    </span>
  );
  return (
    <FileCrumbs path={path} onFolder={onFolder} lead={lead}>
      <SegmentedControl size="sm" label={t.code.diffLayout} value={style} onChange={(next) => onStyle(next === 'split' ? 'split' : 'unified')}>
        <SegmentedControlItem value="unified" label={t.code.unified} isLabelHidden icon={<NavIcon name="rows" />} />
        <SegmentedControlItem value="split" label={t.code.split} isLabelHidden icon={<NavIcon name="split" />} />
      </SegmentedControl>
      <IconAction icon={whole ? 'fold' : 'unfold'} label={whole ? t.code.onlyChanged : t.code.wholeFile} isOn={whole} onClick={() => onWhole(!whole)} />
      {onAsk && <IconAction icon="chat" label={t.code.askFile} onClick={onAsk} />}
      {seen && <label className={`code-review-seen${seen.on ? ' on' : ''}`}><input type="checkbox" checked={seen.on} onChange={seen.onToggle} />{t.code.viewed}</label>}
      {onOpen && <ShowSwitch value="changes" onChange={(next) => { if (next === 'file') onOpen(); }} />}
    </FileCrumbs>
  );
}

function CommentForm({ lines, onSave, onCancel }: { lines: Lines; onSave: (text: string) => void; onCancel: () => void }) {
  const t = useT();
  const [text, setText] = useState('');
  const save = () => { if (text.trim()) onSave(text.trim()); };
  return (
    <div className="code-review-comment-form">
      <Text type="supporting" color="secondary">{t.code.commentOn(lines.from, lines.to, lines.before)}</Text>
      <textarea autoFocus value={text} placeholder={t.code.commentHint} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); if (e.key === 'Escape') onCancel(); }} />
      <span className="code-review-comment-actions">
        <Button size="sm" variant="ghost" label={t.common.cancel} onClick={onCancel} />
        <Button size="sm" variant="primary" label={t.code.addComment} isDisabled={!text.trim()} onClick={save} />
      </span>
    </div>
  );
}

const linesOf = (range: SelectedLineRange | null): Lines | null => (range ? { from: Math.min(range.start, range.end), to: Math.max(range.start, range.end), before: range.side === 'deletions' } : null);

interface ViewProps { source: Source; mode: ChangeMode; path: string; stamp: number | string; onFolder?: ((folder: string) => void) | undefined; onOpen?: (() => void) | undefined; onAsk?: (() => void) | undefined; step?: Step | undefined; seen?: Seen | undefined; drafts?: Drafts | undefined; findings?: Finding[] | undefined }
export function ChangeView({ source, mode, path, stamp, onFolder, onOpen, onAsk, step, seen, drafts, findings = [] }: ViewProps) {
  const t = useT();
  const [style, setStyle] = useState<DiffStyle>(() => (localStorage.getItem(STYLE_KEY) === 'split' ? 'split' : 'unified'));
  const [whole, setWhole] = useState(false);
  const [picked, setPicked] = useState<{ path: string; lines: Lines } | null>(null);
  const lines = picked?.path === path ? picked.lines : null;
  const { change, problem } = useChange(source, mode, path, stamp);
  const restyle = (next: DiffStyle) => { localStorage.setItem(STYLE_KEY, next); setStyle(next); };
  return (
    <>
      <ChangeHead path={path} onFolder={onFolder} style={style} onStyle={restyle} whole={whole} onWhole={setWhole} step={step} seen={seen} onOpen={change?.after !== null ? onOpen : undefined} onAsk={onAsk} />
      {problem && <div className="code-note"><Text color="secondary">{problem}</Text></div>}
      {change?.binary && <div className="code-note"><Text color="secondary">{t.code.binaryChange}</Text></div>}
      {change?.cut && <div className="code-note"><Text type="supporting" color="secondary">{t.code.cut}</Text></div>}
      {drafts && lines && <CommentForm key={`${lines.from}-${lines.to}`} lines={lines} onCancel={() => setPicked(null)} onSave={(text) => { drafts.add({ path, ...lines, text }); setPicked(null); }} />}
      <LooseFindings findings={findings} lines={change?.after?.split('\n').length ?? 0} />
      {change && !change.binary && <DiffBody path={path} change={change} style={style} whole={whole} lines={lines} drafts={drafts} findings={findings} onLines={(chosen) => setPicked(chosen ? { path, lines: chosen } : null)} />}
    </>
  );
}

type Note = { draft: Draft } | { finding: Finding };
const placed = (finding: Finding, lines: number) => finding.line !== null && finding.line >= 1 && finding.line <= lines;

function LooseFindings({ findings, lines }: { findings: Finding[]; lines: number }) {
  const loose = findings.filter((finding) => !placed(finding, lines));
  if (!loose.length) return null;
  return <div className="code-review-loose">{loose.map((finding, i) => <FindingNote key={`${finding.text}-${i}`} finding={finding} />)}</div>;
}

interface BodyProps { path: string; change: FileChange; style: DiffStyle; whole: boolean; lines: Lines | null; drafts?: Drafts | undefined; findings: Finding[]; onLines: (lines: Lines | null) => void }
function DiffBody({ path, change, style, whole, lines, drafts, findings, onLines }: BodyProps) {
  const dark = useDark();
  const length = change.after?.split('\n').length ?? 0;
  const notes: DiffLineAnnotation<Note>[] = [
    ...findings.filter((finding) => placed(finding, length)).map((finding): DiffLineAnnotation<Note> => ({ side: 'additions', lineNumber: finding.line ?? 0, metadata: { finding } })),
    ...(drafts?.drafts ?? []).filter((draft) => draft.path === path).map((draft): DiffLineAnnotation<Note> => ({ side: draft.before ? 'deletions' : 'additions', lineNumber: draft.to, metadata: { draft } })),
  ];
  return (
    <div className="code-shown">
      <MultiFileDiff<Note>
        oldFile={{ name: path, contents: change.before ?? '' }} newFile={{ name: path, contents: change.after ?? '' }}
        lineAnnotations={notes}
        selectedLines={lines ? { start: lines.from, end: lines.to, side: lines.before ? 'deletions' : 'additions' } : null}
        renderAnnotation={(note) => <ShownNote note={note.metadata} drafts={drafts} />}
        options={{
          theme: CODE_THEMES, unsafeCSS: CODE_LOOK, themeType: dark ? 'dark' : 'light', diffStyle: style, overflow: 'scroll', disableFileHeader: true, diffIndicators: 'bars', expandUnchanged: whole,
          enableLineSelection: !!drafts, onLineSelected: (range) => onLines(linesOf(range)),
        }}
      />
    </div>
  );
}

function ShownNote({ note, drafts }: { note: Note; drafts?: Drafts | undefined }) {
  if ('finding' in note) return <FindingNote finding={note.finding} />;
  const { draft } = note;
  return <DraftNote draft={draft} onRemove={drafts ? () => drafts.remove(draft.id) : undefined} />;
}

function FindingNote({ finding }: { finding: Finding }) {
  const t = useT();
  return (
    <div className={`code-review-note finding ${finding.severity}`}>
      <span className="code-review-severity">{t.code.reviewer} · {Object.entries(t.code.severities).find(([key]) => key === finding.severity)?.[1] ?? finding.severity}{finding.line ? ` · ${t.code.lineNo(finding.line)}` : ''}</span>
      <Text>{finding.text}</Text>
    </div>
  );
}

function DraftNote({ draft, onRemove }: { draft: Draft; onRemove?: (() => void) | undefined }) {
  const t = useT();
  return (
    <div className="code-review-note">
      <Text>{draft.text}</Text>
      {onRemove && <button type="button" className="icon-btn" aria-label={t.code.removeComment} title={t.code.removeComment} onClick={onRemove}><NavIcon name="close" /></button>}
    </div>
  );
}
