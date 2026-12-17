import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';
import { KIB, MIB } from '../platform/units';
import { modelOptions, useModels } from '../platform/useModels';
import { SearchDocuments } from './SearchDocuments';

export const INDEX_CHANGED = 'duckdock-knowledge-index';
const VECTORS_CONNECTION = 'knowledge_embed_connection';
const TERMS = 'knowledge_terms_model';
const DIALOG_WIDTH = 520;
interface Status { pages: number; chunks: number; embedded: number; refused: number; termed: number; bytes: number; model: string; connection: string; local: boolean; filling: boolean; error: string; termsModel: string; termsFilling: boolean; termsError: string; flagged: { ref: string; title: string; flag: string }[] }
const sizeText = (bytes: number) => (bytes >= MIB ? `${(bytes / MIB).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / KIB))} KB`);

interface Found { reachable: boolean; error: string; suggested: string; local: boolean; models: { name: string; bytes: number }[] }
interface EmbedConnection { id: string; name: string; local: boolean }
interface Embedders { connections: EmbedConnection[]; found: Found | null }
const TERMS_RUNTIME = 'claude-code';

function useEmbedders(connection: string, notify: (m: string) => void) {
  const [turn, setTurn] = useState(0);
  const asked = `${turn}:${connection}`;
  const [got, setGot] = useState<{ asked: string; embedders: Embedders } | null>(null);
  useEffect(() => {
    let current = true;
    api<Embedders>(`/knowledge/embedders?connection=${encodeURIComponent(connection)}`)
      .then((embedders) => { if (current) setGot({ asked, embedders }); })
      .catch((e: Error) => { if (current) notify(e.message); });
    return () => { current = false; };
  }, [connection, asked, notify]);
  return { embedders: got?.asked === asked ? got.embedders : null, refresh: () => setTurn((n) => n + 1) };
}

function ModelPick({ found, model, onPick, onRefresh }: { found: Found | null; model: string; onPick: (model: string) => void; onRefresh: () => void }) {
  const words = useT().memory.index;
  if (!found) return <Text type="supporting" color="secondary">{words.looking}</Text>;
  const names = found.models.map((x) => x.name);
  const options = [...found.models.map((x) => ({ value: x.name, label: x.bytes ? `${x.name} · ${sizeText(x.bytes)}` : x.name })), ...(model && !names.includes(model) ? [{ value: model, label: model }] : [])];
  return (
    <>
      {options.length > 0 && <Selector label={words.model} description={words.modelHint} options={options} value={model} onChange={(v) => onPick(v ?? '')} />}
      {!found.reachable && <div className="memory-note warn"><Text>{words.serviceDown(found.error)}</Text></div>}
      {found.reachable && names.length === 0 && <div className="memory-note"><Text>{words.noEmbedders(found.suggested)}</Text></div>}
      {(!found.reachable || names.length === 0) && <div className="row"><Button variant="secondary" size="sm" label={words.refresh} onClick={onRefresh} /></div>}
    </>
  );
}

function VectorsPick({ connection, model, onConnection, onModel, notify }: { connection: string; model: string; onConnection: (id: string) => void; onModel: (model: string) => void; notify: (m: string) => void }) {
  const words = useT().memory.index;
  const { embedders, refresh } = useEmbedders(connection, notify);
  if (!embedders) return <Text type="supporting" color="secondary">{words.looking}</Text>;
  if (!embedders.connections.length) return <div className="memory-note"><Text>{words.noConnections}</Text></div>;
  const chosen = embedders.connections.find((c) => c.id === connection);
  const options = [{ value: '', label: words.connectionOff }, ...embedders.connections.map((c) => ({ value: c.id, label: `${c.name} · ${c.local ? words.here : words.away}` }))];
  return (
    <>
      <Selector label={words.connection} description={words.connectionHint} options={options} value={connection} onChange={(v) => onConnection(v ?? '')} />
      {chosen && !chosen.local && <div className="memory-note warn"><Text>{words.outside(chosen.name)}</Text></div>}
      {chosen && <ModelPick found={embedders.found} model={model} onPick={onModel} onRefresh={refresh} />}
    </>
  );
}

function IndexFacts({ status }: { status: Status }) {
  const words = useT().memory.index;
  return (
    <>
      <dl className="index-facts">
        <dt>{words.pages}</dt><dd>{status.pages}</dd>
        <dt>{words.chunks}</dt><dd>{status.chunks}</dd>
        <dt>{words.terms}</dt><dd>{status.termsModel ? words.vectorsOf(status.termed, status.chunks) : words.off}</dd>
        <dt>{words.vectors}</dt><dd>{status.model ? words.vectorsOf(status.embedded, status.chunks) : words.off}</dd>
        <dt>{words.size}</dt><dd>{sizeText(status.bytes)}</dd>
      </dl>
      {status.refused > 0 && <Text type="supporting" color="secondary">{words.refused(status.refused)}</Text>}
      {status.termsError && <div className="memory-note warn"><Text>{words.termsFailed(status.termsError)}</Text></div>}
      {status.error && <div className="memory-note warn"><Text>{words.failed(status.error)}</Text></div>}
      {status.flagged.length > 0 && <div className="memory-note warn"><Text>{words.flagged}</Text><ul className="index-flagged">{status.flagged.map((f) => <li key={`${f.ref}:${f.flag}`}><code>{f.title}</code> — {f.flag}</li>)}</ul></div>}
    </>
  );
}

function SearchSetup({ projectId, status, onClose, notify }: { projectId: string; status: Status; onClose: () => void; notify: (m: string) => void }) {
  const t = useT();
  const words = t.memory.index;
  const [connection, setConnection] = useState('');
  const [model, setModel] = useState(status.model);
  const [terms, setTerms] = useState(status.termsModel);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState('');
  const offered = useModels(TERMS_RUNTIME, null);
  useEffect(() => { api<{ value: string }[]>(`/config?key=${VECTORS_CONNECTION}`).then((got) => setConnection(got[0]?.value ?? '')).catch((e: Error) => notify(e.message)); }, [notify]);
  const save = async () => {
    setSaving(true);
    setFailed('');
    try {
      await api('/settings', 'PATCH', { [TERMS]: terms });
      await api('/knowledge/vectors', 'POST', { connection_id: connection, model: connection ? model : '' });
      onClose();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={DIALOG_WIDTH} maxHeight="88dvh" padding={4}>
      <DialogHeader title={words.title} subtitle={words.about} onOpenChange={onClose} />
      <div className="form-body">
        <IndexFacts status={status} />
        <SearchDocuments projectId={projectId} notify={notify} stamp={status} />
        {offered?.length
          ? <Selector label={words.termsModel} description={words.termsHint} options={modelOptions(offered, terms, words.termsOff)} value={terms} onChange={(v) => setTerms(v ?? '')} />
          : <TextInput label={words.termsModel} description={words.termsHint} placeholder="haiku" value={terms} onChange={(v) => setTerms(v.trim())} />}
        <VectorsPick connection={connection} model={model} onConnection={(id) => { setConnection(id); setModel(''); setFailed(''); }} onModel={(name) => { setModel(name); setFailed(''); }} notify={notify} />
        {failed && <div className="memory-note warn"><Text>{failed}</Text></div>}
        <div className="row end">
          <Button variant="ghost" label={t.common.cancel} onClick={onClose} />
          <Button variant="primary" label={saving ? words.checking : t.common.save} isDisabled={saving || (!!connection && !model)} onClick={() => { void save(); }} />
        </div>
      </div>
    </Dialog>
  );
}

export function SearchIndex({ projectId, notify }: { projectId: string; notify: (m: string) => void }) {
  const t = useT();
  const words = t.memory.index;
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(false);
  const load = useCallback(() => { api<Status>(`/projects/${projectId}/memory/index`).then(setStatus).catch(() => setStatus(null)); }, [projectId]);
  useEffect(() => {
    load();
    window.addEventListener(INDEX_CHANGED, load);
    window.addEventListener('duckdock-memory', load);
    return () => { window.removeEventListener(INDEX_CHANGED, load); window.removeEventListener('duckdock-memory', load); };
  }, [load]);
  if (!status) return null;
  const state = status.error || status.termsError ? 'failed' : status.filling || status.termsFilling ? 'filling' : 'ready';
  const parts = [words.byWords, ...(status.termsModel ? [words.byTerms(status.termed, status.chunks)] : []), ...(status.model ? [words.byMeaning(status.embedded, status.chunks)] : [])];
  return (
    <>
      <button type="button" className={`index-pill ${state}`} onClick={() => setOpen(true)}>
        <span className="index-dot" aria-hidden="true" />
        <span>{parts.join(' · ')}</span>
      </button>
      {open && <SearchSetup projectId={projectId} status={status} onClose={() => { setOpen(false); load(); }} notify={notify} />}
    </>
  );
}
