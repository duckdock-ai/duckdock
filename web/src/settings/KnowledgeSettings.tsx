import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';
import { showSection } from '../platform/route';
import { NavIcon } from '../platform/icons';
import { KIB, MIB } from '../platform/units';
import { modelOptions, useModels } from '../platform/useModels';
import { SettingGroup } from '../platform/SettingRows';
import { useConfigValues } from './useConfigValues';

export const KNOWLEDGE_PARTS = ['terms', 'meaning'] as const;
export type KnowledgePart = (typeof KNOWLEDGE_PARTS)[number];
export const knowledgePartOf = (text: string | null): KnowledgePart | null => KNOWLEDGE_PARTS.find((part) => part === text) ?? null;

const TERMS_KEY = 'knowledge_terms_model';
const EMBED_CONNECTION = 'knowledge_embed_connection';
const EMBED_MODEL = 'knowledge_embed_model';
const TERMS_RUNTIME = 'claude-code';
const OFF = '';
type Notify = (m: string) => void;

interface Found { reachable: boolean; error: string; suggested: string; local: boolean; models: { name: string; bytes: number }[] }
interface EmbedConnection { id: string; name: string; local: boolean }
interface Embedders { connections: EmbedConnection[]; found: Found | null }
const GIB = MIB * KIB;
const sizeText = (bytes: number) => (bytes >= GIB ? `${(bytes / GIB).toFixed(1)} GB` : bytes >= MIB ? `${Math.round(bytes / MIB)} MB` : `${Math.max(1, Math.round(bytes / KIB))} KB`);

function Choice({ label, hint, chosen, busy, onPick }: { label: string; hint?: string; chosen: boolean; busy?: boolean; onPick: () => void }) {
  return (
    <button type="button" className={`set-home-row set-choice${chosen ? ' on' : ''}`} aria-pressed={chosen} disabled={busy} onClick={onPick}>
      <span className="set-home-text"><Text weight="medium" maxLines={1}>{label}</Text>{hint && <Text type="supporting" color="secondary" maxLines={1}>{hint}</Text>}</span>
      <span className="set-choice-mark">{busy ? <Spinner size="sm" /> : chosen ? <NavIcon name="check" /> : null}</span>
    </button>
  );
}

function Note({ children, warn }: { children: ReactNode; warn?: boolean }) {
  return <div className={`memory-note${warn ? ' warn' : ''}`}><Text>{children}</Text></div>;
}

function TermsPick({ value, onDone, notify }: { value: string; onDone: () => void; notify: Notify }) {
  const t = useT();
  const words = t.settings.knowledge;
  const offered = useModels(TERMS_RUNTIME, null);
  const [typed, setTyped] = useState(value);
  const [saving, setSaving] = useState<string | null>(null);
  const pick = (model: string) => { setSaving(model); api('/settings', 'PATCH', { [TERMS_KEY]: model }).then(onDone, (e: Error) => { notify(e.message); setSaving(null); }); };
  if (!offered?.length) {
    return (
      <SettingGroup title={words.terms.model} hint={words.terms.about}>
        <div className="set-free"><TextInput label={words.terms.model} placeholder="haiku" value={typed} onChange={(v) => setTyped(v.trim())} /></div>
        <div className="row end"><Button variant="primary" label={t.common.save} isDisabled={saving !== null} onClick={() => pick(typed)} /></div>
      </SettingGroup>
    );
  }
  return (
    <SettingGroup title={words.terms.model} hint={words.terms.about}>
      {modelOptions(offered, value, words.off).map((one) => <Choice key={one.value} label={one.label} chosen={one.value === value} busy={saving === one.value} onPick={() => pick(one.value)} />)}
    </SettingGroup>
  );
}

function useEmbedders(connection: string, turn: number, notify: Notify): Embedders | null {
  const asked = `${turn}:${connection}`;
  const [got, setGot] = useState<{ asked: string; embedders: Embedders } | null>(null);
  useEffect(() => {
    let current = true;
    api<Embedders>(`/knowledge/embedders?connection=${encodeURIComponent(connection)}`).then((embedders) => { if (current) setGot({ asked, embedders }); }).catch((e: Error) => notify(e.message));
    return () => { current = false; };
  }, [connection, asked, notify]);
  return got?.asked === asked ? got.embedders : null;
}

function ModelRows({ found, model, saving, onPick, onRefresh }: { found: Found | null; model: string; saving: string | null; onPick: (name: string) => void; onRefresh: () => void }) {
  const words = useT().settings.knowledge.meaning;
  if (!found) return <span className="intro-wait"><Spinner size="sm" /><Text color="secondary">{words.looking}</Text></span>;
  if (!found.reachable) return <><Note warn>{words.down(found.error)}</Note><div className="row"><Button size="sm" variant="secondary" label={words.refresh} onClick={onRefresh} /></div></>;
  if (!found.models.length) return <><Note>{words.none(found.suggested)}</Note><div className="row"><Button size="sm" variant="secondary" label={words.refresh} onClick={onRefresh} /></div></>;
  return <>{found.models.map((one) => <Choice key={one.name} label={one.name} hint={one.bytes ? sizeText(one.bytes) : undefined} chosen={one.name === model} busy={saving === one.name} onPick={() => onPick(one.name)} />)}</>;
}

function MeaningPick({ connection, model, onDone, notify }: { connection: string; model: string; onDone: () => void; notify: Notify }) {
  const words = useT().settings.knowledge.meaning;
  const [picked, setPicked] = useState(connection);
  const [turn, setTurn] = useState(0);
  const [saving, setSaving] = useState<string | null>(null);
  const [failed, setFailed] = useState('');
  const embedders = useEmbedders(picked, turn, notify);
  const apply = (id: string, name: string) => { setSaving(name || OFF); setFailed(''); api('/knowledge/vectors', 'POST', { connection_id: id, model: name }).then(onDone, (e: Error) => { setFailed(e.message); setSaving(null); }); };
  const chosen = embedders?.connections.find((one) => one.id === picked);
  return (
    <>
      <SettingGroup title={words.connection} hint={words.about}>
        {!embedders && <span className="intro-wait"><Spinner size="sm" /><Text color="secondary">{words.looking}</Text></span>}
        {embedders && !embedders.connections.length && <div className="set-free set-empty"><Text color="secondary">{words.noConnections}</Text><Button size="sm" variant="secondary" label={words.openModels} onClick={() => showSection('models')} /></div>}
        {embedders && embedders.connections.length > 0 && <Choice label={words.off} chosen={!picked} busy={saving === OFF} onPick={() => { setPicked(OFF); apply(OFF, OFF); }} />}
        {embedders?.connections.map((one) => <Choice key={one.id} label={one.name} hint={one.local ? words.here : words.away} chosen={one.id === picked} onPick={() => setPicked(one.id)} />)}
      </SettingGroup>
      {chosen && (
        <SettingGroup title={words.model}>
          {!chosen.local && <Note warn>{words.outside(chosen.name)}</Note>}
          <ModelRows found={embedders?.found ?? null} model={picked === connection ? model : ''} saving={saving} onPick={(name) => apply(chosen.id, name)} onRefresh={() => setTurn((n) => n + 1)} />
          {failed && <Note warn>{failed}</Note>}
        </SettingGroup>
      )}
    </>
  );
}

function Row({ name, about, value, onOpen }: { name: string; about: string; value: string; onOpen: () => void }) {
  return (
    <button type="button" className="set-home-row" onClick={onOpen}>
      <span className="set-home-text"><Text weight="medium" maxLines={1}>{name}</Text><Text type="supporting" color="secondary" maxLines={2}>{about}</Text></span>
      <span className="set-home-meta">{value}</span>
      <span className="set-home-chevron"><NavIcon name="next" /></span>
    </button>
  );
}

export function KnowledgeSettings({ part, onPart, notify }: { part: KnowledgePart | null; onPart: (part: KnowledgePart | null) => void; notify: Notify }) {
  const words = useT().settings.knowledge;
  const [values] = useConfigValues(notify);
  const terms = values[TERMS_KEY] ?? '';
  const connection = values[EMBED_CONNECTION] ?? '';
  const model = values[EMBED_MODEL] ?? '';
  if (part === 'terms') return <TermsPick value={terms} onDone={() => onPart(null)} notify={notify} />;
  if (part === 'meaning') return <MeaningPick connection={connection} model={model} onDone={() => onPart(null)} notify={notify} />;
  return (
    <SettingGroup title={words.searchTitle}>
      <Row name={words.terms.name} about={words.terms.about} value={terms || words.off} onOpen={() => onPart('terms')} />
      <Row name={words.meaning.name} about={words.meaning.rowAbout} value={connection && model ? model : words.off} onOpen={() => onPart('meaning')} />
    </SettingGroup>
  );
}
