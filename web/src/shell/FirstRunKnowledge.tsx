import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Switch } from '@astryxdesign/core/Switch';
import type { SetupFix } from '../../../server/src/admin/setup.shared';
import { api, type Project } from '../platform/api';
import { NavIcon, type IconName } from '../platform/icons';
import { useT } from '../platform/i18n';
import { StepNav, type StepMoves } from './FirstRunFrame';

const TERMS_MODEL = 'knowledge_terms_model';
const SMALL_MODEL = 'haiku';
const SHOWN_LEFT_OUT = 3;
interface Previewed { path: string; format: string; chunks: number; reason: string }
interface Offer {
  documents: { on: boolean; globs: string[]; files: Previewed[]; rules: string[] };
  terms: { on: boolean; model: string; connection: string; requests: number };
  vectors: { on: boolean; model: string; fix: SetupFix | null };
}

function Row({ icon, name, children, control, n }: { icon: IconName; name: string; children: ReactNode; control: ReactNode; n: number }) {
  return (
    <li className="intro-knowledge-row" style={{ animationDelay: `calc(${n} * var(--intro-stagger))` }}>
      <span className="intro-source-glyph"><NavIcon name={icon} /></span>
      <span className="intro-place-text">
        <span className="intro-place-name">{name}</span>
        {children}
      </span>
      <span className="intro-knowledge-control">{control}</span>
    </li>
  );
}

function formatsLine(files: Previewed[], formatName: (format: string, n: number) => string): string {
  const counts = new Map<string, number>();
  for (const file of files) counts.set(file.format, (counts.get(file.format) ?? 0) + 1);
  return [...counts].map(([format, n]) => formatName(format, n)).join(', ');
}

function DocumentsRow({ offer, on, onChange }: { offer: Offer['documents']; on: boolean; onChange: (on: boolean) => void }) {
  const words = useT().firstRun.knowledge;
  const read = offer.files.filter((f) => !f.reason);
  const left = offer.files.filter((f) => f.reason);
  return (
    <Row icon="fileText" name={words.documents} n={0} control={read.length ? <Switch label={words.documents} isLabelHidden value={on} onChange={onChange} /> : null}>
      <span className="intro-place-line">{read.length ? words.found(offer.globs.join(', '), read.length, formatsLine(read, words.format)) : words.nothingFound(offer.globs.join(', '))}</span>
      {left.length > 0 && <span className="intro-note">{words.leftOut(left.slice(0, SHOWN_LEFT_OUT).map((f) => `${f.path} (${Object.entries(words.reasons).find(([key]) => key === f.reason)?.[1] ?? f.reason})`).join(', '), left.length)}</span>}
      {offer.rules.length > 0 && <span className="intro-note">{words.rules(offer.rules.join(', '))}</span>}
    </Row>
  );
}

function VectorsRow({ offer, onDone, notify }: { offer: Offer['vectors']; onDone: () => void; notify: (m: string) => void }) {
  const words = useT().firstRun.knowledge;
  const [busy, setBusy] = useState(false);
  const fix = offer.fix?.kind === 'run' ? offer.fix : null;
  const act = () => {
    if (!fix) return;
    setBusy(true);
    api(`/commands/${encodeURIComponent(fix.name)}`, 'POST', fix.input).then(onDone).catch((e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  const control = offer.on ? <span className="intro-chip ok"><NavIcon name="check" />{words.vectorsOn(offer.model)}</span> : fix ? <Button size="sm" variant="secondary" label={words.vectorsAct} isLoading={busy} isDisabled={busy} onClick={act} /> : null;
  return (
    <Row icon="search" name={words.vectors} n={2} control={control}>
      <span className="intro-place-line">{words.vectorsLine}</span>
      {!offer.on && <span className="intro-note">{fix ? fix.label : words.vectorsLater}</span>}
    </Row>
  );
}

export function KnowledgeStep({ project, nav, notify }: { project: Project | undefined; nav: StepMoves; notify: (m: string) => void }) {
  const t = useT();
  const words = t.firstRun.knowledge;
  const [offer, setOffer] = useState<Offer | null>(null);
  const [documents, setDocuments] = useState(true);
  const [terms, setTerms] = useState(true);
  const [saving, setSaving] = useState(false);
  const [turn, setTurn] = useState(0);
  const id = project?.id ?? '';
  useEffect(() => {
    if (!id) return undefined;
    let current = true;
    api<Offer>(`/projects/${id}/setup/knowledge`).then((got) => { if (!current) return; setOffer(got); setDocuments(got.documents.on || got.documents.files.some((f) => !f.reason)); setTerms(got.terms.on); }).catch((e: Error) => notify(e.message));
    return () => { current = false; };
  }, [id, turn, notify]);
  const onward = { onBack: nav.onBack, onLater: null, next: { label: t.firstRun.onboard.next, onClick: nav.onNext } };
  if (!project) return <><div className="intro-card intro-working"><span className="intro-note">{words.noProject}</span></div><StepNav nav={onward} /></>;
  if (!offer) return <><div className="intro-card intro-working intro-knowledge-wait"><Spinner size="sm" /><span className="intro-note">{words.looking}</span></div><StepNav nav={{ ...onward, onLater: nav.onNext, next: null }} /></>;
  const apply = async () => {
    setSaving(true);
    try {
      await api(`/projects/${id}/knowledge/documents`, 'PUT', { globs: documents ? offer.documents.globs : [] });
      if (terms !== offer.terms.on) await api('/settings', 'PATCH', { [TERMS_MODEL]: terms ? offer.terms.model || SMALL_MODEL : '' });
      nav.onNext();
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <ul className="intro-card intro-knowledge" aria-label={words.aria}>
        <DocumentsRow offer={offer.documents} on={documents} onChange={setDocuments} />
        <Row icon="text" name={words.terms} n={1} control={<Switch label={words.terms} isLabelHidden value={terms} onChange={setTerms} />}>
          <span className="intro-place-line">{words.termsLine(offer.terms.model || SMALL_MODEL, offer.terms.connection, offer.terms.requests)}</span>
        </Row>
        <VectorsRow offer={offer.vectors} onDone={() => setTurn((n) => n + 1)} notify={notify} />
      </ul>
      <span className="intro-note">{words.benefit}</span>
      <StepNav nav={{ onBack: nav.onBack, onLater: nav.onNext, next: { label: saving ? words.saving : t.firstRun.onboard.next, isBusy: saving, onClick: () => { void apply(); } } }} />
    </>
  );
}
