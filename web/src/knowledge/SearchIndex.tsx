import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';
import { KIB, MIB, SECOND_MS } from '../platform/units';
import { modelOptions, useModels } from '../platform/useModels';

export const INDEX_CHANGED = 'duckdock-knowledge-index';
const MODEL = 'knowledge_embed_model';
const URL = 'knowledge_embed_url';
const TERMS = 'knowledge_terms_model';
const DIALOG_WIDTH = 520;
interface Status { pages: number; chunks: number; embedded: number; refused: number; termed: number; bytes: number; model: string; filling: boolean; error: string; termsModel: string; termsFilling: boolean; termsError: string }
const sizeText = (bytes: number) => (bytes >= MIB ? `${(bytes / MIB).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / KIB))} KB`);

interface Found { reachable: boolean; error: string; suggested: string; models: { name: string; bytes: number }[] }
interface Checked { ok: boolean; dimensions: number; ms: number; error: string }
type CheckState = { at: 'idle' } | { at: 'checking' } | { at: 'done'; result: Checked };
const IDLE: CheckState = { at: 'idle' };
const TERMS_RUNTIME = 'claude-code';

function useEmbedders(url: string, notify: (m: string) => void) {
  const [turn, setTurn] = useState(0);
  const asked = `${turn}:${url}`;
  const [got, setGot] = useState<{ asked: string; found: Found } | null>(null);
  useEffect(() => {
    if (!url) return undefined;
    let current = true;
    api<Found>(`/knowledge/embedders?url=${encodeURIComponent(url)}`)
      .then((found) => { if (current) setGot({ asked, found }); })
      .catch((e: Error) => { if (current) { setGot({ asked, found: { reachable: false, error: e.message, suggested: '', models: [] } }); notify(e.message); } });
    return () => { current = false; };
  }, [url, asked, notify]);
  return { found: got?.asked === asked ? got.found : null, refresh: () => setTurn((n) => n + 1) };
}

function EmbedderPick({ found, model, onPick, onRefresh }: { found: Found | null; model: string; onPick: (model: string) => void; onRefresh: () => void }) {
  const words = useT().memory.index;
  if (!found) return <Text type="supporting" color="secondary">{words.looking}</Text>;
  const names = found.models.map((x) => x.name);
  const options = [{ value: '', label: words.modelOff }, ...found.models.map((x) => ({ value: x.name, label: `${x.name} · ${sizeText(x.bytes)}` })), ...(model && !names.includes(model) ? [{ value: model, label: model }] : [])];
  return (
    <>
      <Selector label={words.model} description={words.modelHint} options={options} value={model} onChange={(v) => onPick(v ?? '')} />
      {!found.reachable && <div className="memory-note warn"><Text>{words.serviceDown(found.error)}</Text></div>}
      {found.reachable && names.length === 0 && <div className="memory-note"><Text>{words.noEmbedders(found.suggested)}</Text></div>}
      {(!found.reachable || names.length === 0) && <div className="row"><Button variant="secondary" size="sm" label={words.refresh} onClick={onRefresh} /></div>}
    </>
  );
}

function SearchSetup({ status, onClose, notify }: { status: Status; onClose: () => void; notify: (m: string) => void }) {
  const t = useT();
  const words = t.memory.index;
  const [model, setModel] = useState(status.model);
  const [url, setUrl] = useState('');
  const [asked, setAsked] = useState('');
  const [terms, setTerms] = useState(status.termsModel);
  const [check, setCheck] = useState<CheckState>(IDLE);
  const offered = useModels(TERMS_RUNTIME, null);
  const { found, refresh } = useEmbedders(asked, notify);
  useEffect(() => { api<{ value: string }[]>(`/config?key=${URL}`).then((got) => { const value = got[0]?.value ?? ''; setUrl(value); setAsked(value); }).catch((e: Error) => notify(e.message)); }, [notify]);
  const pick = (name: string) => { setModel(name); setCheck(IDLE); };
  const tried = async (): Promise<boolean> => {
    setCheck({ at: 'checking' });
    const result = await api<Checked>('/knowledge/embedders/check', 'POST', { url, model }).catch((e: Error): Checked => ({ ok: false, dimensions: 0, ms: 0, error: e.message }));
    setCheck({ at: 'done', result });
    return result.ok;
  };
  const save = async () => {
    if (model && !(await tried())) return;
    api('/settings', 'PATCH', { [URL]: url, [MODEL]: model, [TERMS]: terms }).then(onClose).catch((e: Error) => notify(e.message));
  };
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={DIALOG_WIDTH} maxHeight="88dvh" padding={4}>
      <DialogHeader title={words.title} subtitle={words.about} onOpenChange={onClose} />
      <div className="form-body">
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
        {offered?.length
          ? <Selector label={words.termsModel} description={words.termsHint} options={modelOptions(offered, terms, words.termsOff)} value={terms} onChange={(v) => setTerms(v ?? '')} />
          : <TextInput label={words.termsModel} description={words.termsHint} placeholder="haiku" value={terms} onChange={(v) => setTerms(v.trim())} />}
        <TextInput label={words.url} description={words.urlHint} value={url} onChange={(v) => { setUrl(v); setCheck(IDLE); }} onBlur={() => setAsked(url.trim())} />
        <EmbedderPick found={found} model={model} onPick={pick} onRefresh={refresh} />
        {check.at === 'done' && <div className={`memory-note${check.result.ok ? '' : ' warn'}`}><Text>{check.result.ok ? words.checkOk(check.result.dimensions, (check.result.ms / SECOND_MS).toFixed(1)) : words.checkFailed(check.result.error)}</Text></div>}
        <div className="row end">
          {model && <Button variant="secondary" label={check.at === 'checking' ? words.checking : words.check} isDisabled={check.at === 'checking'} onClick={() => { void tried(); }} />}
          <Button variant="ghost" label={t.common.cancel} onClick={onClose} />
          <Button variant="primary" label={t.common.save} isDisabled={check.at === 'checking'} onClick={() => { void save(); }} />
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
      {open && <SearchSetup status={status} onClose={() => { setOpen(false); load(); }} notify={notify} />}
    </>
  );
}
