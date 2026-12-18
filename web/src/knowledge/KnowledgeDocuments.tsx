import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Drawer } from '@astryxdesign/core/Drawer';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { api } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { NavIcon, type IconName } from '../platform/icons';
import { KIB, MIB } from '../platform/units';
import { DocumentParse, type DocumentReport } from './DocumentParse';
import { INDEX_CHANGED } from './SearchIndex';

const GLOB_ROWS = 3;
const DRAWER_WIDTH = 460;
const SKIP_REASONS = ['no_text', 'encrypted', 'failed', 'empty', 'too_large'] as const;
type SkipReason = (typeof SKIP_REASONS)[number];
const FORMAT_ICONS: Record<string, IconName> = { pdf: 'fileText', docx: 'fileText', csv: 'fileData', xlsx: 'fileData', pptx: 'fileImage', image: 'fileImage', html: 'globe' };
interface Listed { path: string; format: string; state: 'indexed' | 'skipped'; reason: string; detail: string; pages: number; chars: number; report: DocumentReport }
export interface DocumentsListed { globs: string[]; defaults: string[]; formats: { id: string; name: string; extensions: string[] }[]; documents: Listed[] }
type Words = Dict['memory']['index']['documents'];
type Notify = (m: string) => void;
const reasonOf = (reason: string): SkipReason => SKIP_REASONS.find((r) => r === reason) ?? 'failed';
const sizeText = (chars: number) => (chars >= MIB ? `${(chars / MIB).toFixed(1)} M` : chars >= KIB ? `${Math.round(chars / KIB)} K` : String(chars));
const globsOf = (text: string) => text.split(/[\n,]+/).map((g) => g.trim()).filter(Boolean);
const nameOf = (path: string) => path.split('/').pop() ?? path;
const folderOf = (path: string) => path.split('/').slice(0, -1).join('/');

function stateOf(words: Words, doc: Listed): { text: string; tone: 'warn' | 'quiet' } | null {
  if (doc.state === 'skipped') return { text: words.reasons[reasonOf(doc.reason)], tone: 'warn' };
  if (doc.report.waiting) return { text: words.waits, tone: 'warn' };
  if (doc.report.error) return { text: words.failedPictures, tone: 'warn' };
  const left = doc.report.skipped.filter((one) => one.why !== 'waiting').length;
  return left ? { text: words.leftOut(left), tone: 'quiet' } : null;
}

const metaOf = (words: Words, doc: Listed) => [doc.pages ? words.pages(doc.pages) : '', doc.report.parts > 1 ? words.parse.parts(doc.report.parts) : '', doc.state === 'indexed' ? words.chars(sizeText(doc.chars)) : ''].filter(Boolean).join(' · ');

function DocumentRow({ doc, onOpen }: { doc: Listed; onOpen: () => void }) {
  const words = useT().memory.index.documents;
  const state = stateOf(words, doc);
  return (
    <li>
      <button type="button" className={`doc-row${doc.state === 'skipped' ? ' skipped' : ''}`} onClick={onOpen}>
        <span className="doc-icon"><NavIcon name={FORMAT_ICONS[doc.format] ?? 'file'} /></span>
        <span className="doc-name"><b>{nameOf(doc.path)}</b>{folderOf(doc.path) && <span>{folderOf(doc.path)}</span>}</span>
        <span className="doc-meta">{metaOf(words, doc)}</span>
        {state && <span className={`doc-state ${state.tone}`}>{state.text}</span>}
      </button>
    </li>
  );
}

function DocumentPanel({ doc, projectId, onClose, notify }: { doc: Listed; projectId: string; onClose: () => void; notify: Notify }) {
  const t = useT();
  const words = t.memory.index.documents;
  const state = stateOf(words, doc);
  return (
    <Drawer isOpen onOpenChange={(open) => { if (!open) onClose(); }} label={doc.path} width={DRAWER_WIDTH} hasScrim={false} padding={5}>
      <div className="doc-panel">
        <header>
          <span className="doc-panel-top">
            <span className="doc-icon large"><NavIcon name={FORMAT_ICONS[doc.format] ?? 'file'} /></span>
            <IconButton size="sm" variant="ghost" label={t.common.close} tooltip={t.common.close} icon={<Icon icon="close" />} onClick={onClose} />
          </span>
          <h2>{nameOf(doc.path)}</h2>
          <code>{doc.path}</code>
          <Text type="supporting" color="secondary">{[doc.format.toUpperCase(), metaOf(words, doc)].filter(Boolean).join(' · ')}</Text>
          {state && <span className={`doc-state ${state.tone}`}>{state.text}</span>}
        </header>
        <DocumentParse projectId={projectId} path={doc.path} report={doc.report} notify={notify} />
      </div>
    </Drawer>
  );
}

function Masks({ listed, saving, onSave, onDone }: { listed: DocumentsListed; saving: boolean; onSave: (globs: string[]) => void; onDone: () => void }) {
  const t = useT();
  const words = t.memory.index.documents;
  const [globs, setGlobs] = useState(listed.globs.join('\n'));
  return (
    <div className="doc-masks">
      <TextArea label={words.globs} description={words.globsHint} rows={GLOB_ROWS} value={globs} onChange={(v) => setGlobs(v ?? '')} />
      <div className="row">
        {listed.globs.length > 0 && <Button size="sm" variant="ghost" label={words.turnOff} isDisabled={saving} onClick={() => onSave([])} />}
        <span className="grow" />
        <Button size="sm" variant="ghost" label={t.common.cancel} onClick={onDone} />
        <Button size="sm" variant="primary" label={saving ? words.saving : words.apply} isDisabled={saving || !globsOf(globs).length} onClick={() => onSave(globsOf(globs))} />
      </div>
    </div>
  );
}

function useDocuments(projectId: string, notify: Notify) {
  const [listed, setListed] = useState<DocumentsListed | null>(null);
  const load = useCallback(() => { api<DocumentsListed>(`/projects/${projectId}/knowledge/documents`).then(setListed).catch((e: Error) => notify(e.message)); }, [projectId, notify]);
  useEffect(() => {
    load();
    window.addEventListener(INDEX_CHANGED, load);
    return () => window.removeEventListener(INDEX_CHANGED, load);
  }, [load]);
  return { listed, load };
}

export function KnowledgeDocuments({ projectId, notify }: { projectId: string; notify: Notify }) {
  const words = useT().memory.index.documents;
  const { listed, load } = useDocuments(projectId, notify);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  if (!listed) return null;
  const save = (list: string[]) => { setSaving(true); api(`/projects/${projectId}/knowledge/documents`, 'PUT', { globs: list }).then(() => { setEditing(false); load(); }).catch((e: Error) => notify(e.message)).finally(() => setSaving(false)); };
  const on = listed.globs.length > 0;
  const shown = listed.documents.find((doc) => doc.path === open);
  return (
    <section className="home-documents" aria-label={words.title}>
      <header>
        <h2>{words.title}</h2>
        {on && !editing && <Text type="supporting" color="secondary" maxLines={1}>{words.from(listed.globs.join(', '))}</Text>}
        <span className="grow" />
        {on && !editing && <Button size="sm" variant="ghost" label={words.change} onClick={() => setEditing(true)} />}
      </header>
      {editing && <Masks listed={listed} saving={saving} onSave={save} onDone={() => setEditing(false)} />}
      {!on && !editing && (
        <div className="doc-off">
          <Text color="secondary">{words.off}</Text>
          <Button size="sm" variant="secondary" label={saving ? words.saving : words.turnOn} isDisabled={saving} onClick={() => save(listed.defaults)} />
        </div>
      )}
      {on && !listed.documents.length && <Text color="secondary">{words.none}</Text>}
      {on && listed.documents.length > 0 && <ul className="doc-rows">{listed.documents.map((doc) => <DocumentRow key={doc.path} doc={doc} onOpen={() => setOpen(doc.path)} />)}</ul>}
      {shown && <DocumentPanel key={shown.path} doc={shown} projectId={projectId} onClose={() => setOpen(null)} notify={notify} />}
    </section>
  );
}
