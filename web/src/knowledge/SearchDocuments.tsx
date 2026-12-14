import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';
import { KIB, MIB } from '../platform/units';

const GLOB_ROWS = 3;
const SKIP_REASONS = ['no_text', 'encrypted', 'failed', 'empty', 'too_large'] as const;
type SkipReason = (typeof SKIP_REASONS)[number];
interface Listed { path: string; format: string; state: 'indexed' | 'skipped'; reason: string; detail: string; pages: number; chars: number }
export interface DocumentsListed { globs: string[]; defaults: string[]; formats: { id: string; name: string; extensions: string[] }[]; documents: Listed[] }
const reasonOf = (reason: string): SkipReason => SKIP_REASONS.find((r) => r === reason) ?? 'failed';
const sizeText = (chars: number) => (chars >= MIB ? `${(chars / MIB).toFixed(1)} M` : chars >= KIB ? `${Math.round(chars / KIB)} K` : String(chars));
const globsOf = (text: string) => text.split(/[\n,]+/).map((g) => g.trim()).filter(Boolean);

function DocumentRow({ doc }: { doc: Listed }) {
  const words = useT().memory.index.documents;
  const meta = [doc.format.toUpperCase(), doc.pages ? words.pages(doc.pages) : '', doc.state === 'indexed' ? words.chars(sizeText(doc.chars)) : ''].filter(Boolean).join(' · ');
  return (
    <li className={`index-document ${doc.state}`}>
      <div className="index-document-name"><code>{doc.path}</code><span>{meta}</span></div>
      {doc.state === 'indexed' ? <Badge variant="success" label={words.indexed} /> : <Badge variant="warning" label={words.reasons[reasonOf(doc.reason)]} />}
    </li>
  );
}

export function SearchDocuments({ projectId, notify }: { projectId: string; notify: (m: string) => void }) {
  const words = useT().memory.index.documents;
  const [listed, setListed] = useState<DocumentsListed | null>(null);
  const [globs, setGlobs] = useState('');
  const [saving, setSaving] = useState(false);
  const load = useCallback(() => { api<DocumentsListed>(`/projects/${projectId}/knowledge/documents`).then((got) => { setListed(got); setGlobs(got.globs.join('\n')); }).catch((e: Error) => notify(e.message)); }, [projectId, notify]);
  useEffect(() => { load(); }, [load]);
  if (!listed) return null;
  const save = (list: string[]) => { setSaving(true); api(`/projects/${projectId}/knowledge/documents`, 'PUT', { globs: list }).then(load).catch((e: Error) => notify(e.message)).finally(() => setSaving(false)); };
  const on = listed.globs.length > 0;
  const changed = globsOf(globs).join('\n') !== listed.globs.join('\n');
  const skipped = listed.documents.filter((d) => d.state === 'skipped').length;
  return (
    <section className="index-documents">
      <Switch label={words.title} value={on} isDisabled={saving} onChange={(next) => save(next ? listed.defaults : [])} />
      <Text type="supporting" color="secondary">{words.about(listed.formats.flatMap((f) => f.extensions).join(' '))}</Text>
      {on && (
        <>
          <TextArea label={words.globs} description={words.globsHint} rows={GLOB_ROWS} value={globs} onChange={(v) => setGlobs(v ?? '')} />
          {changed && <div className="row end"><Button size="sm" variant="secondary" label={saving ? words.saving : words.apply} isDisabled={saving || !globsOf(globs).length} onClick={() => save(globsOf(globs))} /></div>}
          {listed.documents.length
            ? <>
                <Text type="supporting" color="secondary">{words.found(listed.documents.length - skipped, skipped)}</Text>
                <ul className="index-documents-list">{listed.documents.map((doc) => <DocumentRow key={doc.path} doc={doc} />)}</ul>
              </>
            : <div className="memory-note"><Text>{words.none}</Text></div>}
        </>
      )}
    </section>
  );
}
