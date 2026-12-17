import { useCallback, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import type { Way } from '../../../server/src/shapes/ways.shared';
import { CUSTOM_PROVIDER } from '../../../server/src/agents/providers.shared';
import { LeadBlob } from '../agents/Blob';
import { api, type Connection } from '../platform/api';
import { NavIcon } from '../platform/icons';
import { useT, type Dict } from '../platform/i18n';
import { ServiceIcon } from '../platform/ServiceIcon';
import { complete, draftFor, isFailure, nameOf, saveAndCheck, useOffered, WayChoice, WayFields, type Done, type Draft, type Offered } from '../settings/Models';
import { ModelChips } from './ModelChips';
import { Decoded } from './Decoded';
import { StepNav, type StepMoves } from './FirstRunFrame';

type Notify = (m: string) => void;
type Phase = { at: 'pick' } | { at: 'form'; offered: Offered; draft?: Draft } | { at: 'checking'; offered: Offered } | { at: 'done'; offered: Offered; draft: Draft; done: Done };
const CHECKING_DUCK = 44;

const foundLine = (t: Dict, p: Offered) => (p.account?.signedIn ? t.firstRun.foundLogin(p.name) : p.found ? t.firstRun.foundServer(p.name) : p.env_key ? t.firstRun.foundEnv(p.env_key) : '');
const wayLine = (t: Dict, p: Offered, way: Way) => (way === 'local' && p.account && !p.account.installed ? t.firstRun.wayNotInstalled(t.models.ways[way].label) : t.models.ways[way].label);
const pitchOf = (t: Dict, p: Offered) => (p.id === CUSTOM_PROVIDER ? t.models.customHint : p.ways.map((way) => wayLine(t, p, way)).join(' · '));
const firstWay = (p: Offered): Way => (p.account?.signedIn && p.ways.includes('local') ? 'local' : p.ways.find((way) => way !== 'local') ?? p.ways[0] ?? 'local');

function ProviderRow({ offered, found, featured, onPick, n }: { offered: Offered; found: string; featured: boolean; onPick: () => void; n: number }) {
  const t = useT();
  return (
    <button type="button" className={`intro-provider${featured ? ' featured' : ''}`} style={{ animationDelay: `calc(${n} * var(--intro-stagger))` }} onClick={onPick}>
      <ServiceIcon icon={offered.icon} name={nameOf(t, offered)} />
      <span className="intro-provider-text">
        <span className="intro-provider-name">{nameOf(t, offered)}{featured && <span className="intro-quick">{t.firstRun.recommended}</span>}</span>
        <span className="intro-provider-pitch">{found || pitchOf(t, offered)}</span>
      </span>
      <NavIcon name="next" />
    </button>
  );
}

function Picker({ offered, onPick }: { offered: Offered[]; onPick: (p: Offered) => void }) {
  const t = useT();
  const [all, setAll] = useState(false);
  const found = offered.filter((p) => foundLine(t, p));
  const rest = offered.filter((p) => !foundLine(t, p));
  const main = rest.filter((p) => p.popular);
  const more = rest.filter((p) => !p.popular);
  const shown = [...main, ...(all ? more : [])];
  return (
    <div className="intro-providers" role="list" aria-label={t.firstRun.providersAria}>
      {found.length > 0 && <span className="intro-overline">{t.firstRun.found}</span>}
      {found.map((p, i) => <ProviderRow key={p.id} offered={p} found={foundLine(t, p)} featured={i === 0} n={i} onPick={() => onPick(p)} />)}
      {found.length > 0 && <span className="intro-rule" aria-hidden="true" />}
      {shown.map((p, i) => <ProviderRow key={p.id} offered={p} found="" featured={false} n={found.length + i} onPick={() => onPick(p)} />)}
      {more.length > 0 && (
        <button type="button" className="intro-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t.firstRun.fewerProviders : t.firstRun.otherProviders}<NavIcon name={all ? 'up' : 'down'} />
        </button>
      )}
    </div>
  );
}

function KeyForm({ offered, kept, made, locked, onBack, onCheck, onAccount, notify }: { offered: Offered; kept: Draft | undefined; made: string | null; locked: boolean; onBack: () => void; onCheck: (draft: Draft) => void; onAccount: () => void; notify: Notify }) {
  const t = useT();
  const [draft, setDraft] = useState<Draft>(() => kept ?? draftFor(t, offered, firstWay(offered)));
  const set = useCallback((f: Partial<Draft>) => setDraft((d) => ({ ...d, ...f })), []);
  const ready = complete(draft, offered, false);
  return (
    <form className="intro-card intro-form" onSubmit={(e) => { e.preventDefault(); if (ready) onCheck(draft); }}>
      <button type="button" className="intro-back" onClick={onBack}><NavIcon name="back" />{t.firstRun.allProviders}</button>
      <div className="intro-form-head">
        <ServiceIcon icon={offered.icon} name={nameOf(t, offered)} />
        <Text weight="semibold" size="lg">{nameOf(t, offered)}</Text>
      </div>
      {!locked && <WayChoice ways={offered.ways} draft={draft} set={set} />}
      <WayFields offered={offered} draft={draft} set={set} kept={false} saved={made ?? undefined} plain onAccount={onAccount} notify={notify} />
      <div className="intro-form-foot">
        <Text type="supporting" color="secondary">{t.models.testNote}</Text>
        <Button type="submit" variant="primary" label={t.firstRun.connectAndCheck} isDisabled={!ready} />
      </div>
    </form>
  );
}

function Failed({ done, onFix, onOther }: { done: Done; onFix: () => void; onOther: () => void }) {
  const t = useT();
  const failure = t.models.failures[isFailure(t, done.reason) ? done.reason : 'unknown'];
  return (
    <div className="intro-card intro-failed" role="alert">
      <span className="intro-failed-mark" aria-hidden="true"><NavIcon name="close" /></span>
      <div className="intro-failed-text">
        <Text weight="semibold">{failure.label}</Text>
        <Text type="supporting">{failure.fix}</Text>
        {done.detail && <details className="intro-details"><summary>{t.firstRun.details}</summary><code>{done.detail}</code></details>}
      </div>
      <div className="intro-actions">
        <Button variant="ghost" label={t.firstRun.pickOther} onClick={onOther} />
        <Button variant="primary" label={t.firstRun.fixAndRetry} onClick={onFix} />
      </div>
    </div>
  );
}

function Connected({ name, detail }: { name: string; detail: string }) {
  const t = useT();
  return (
    <div className="intro-moment">
      <span className="intro-success" aria-hidden="true"><NavIcon name="check" /></span>
      <Decoded text={t.firstRun.connected(name)} />
      <Text type="supporting" color="secondary">{t.firstRun.replied}</Text>
      {detail && <code className="intro-reply">{detail}</code>}
    </div>
  );
}

function Working({ connections, onAnother }: { connections: Connection[]; onAnother: () => void }) {
  const t = useT();
  return (
    <div className="intro-card intro-working">
      <span className="intro-overline">{t.firstRun.working}</span>
      <div className="intro-chips"><ModelChips connections={connections} /></div>
      <div className="intro-actions">
        <Button variant="secondary" label={t.firstRun.another} onClick={onAnother} />
      </div>
    </div>
  );
}

function ModelBody({ connections, notify }: { connections: Connection[]; notify: Notify }) {
  const t = useT();
  const [offered, reload] = useOffered();
  const [phase, setPhase] = useState<Phase>({ at: 'pick' });
  const [made, setMade] = useState<{ id: string; fresh: boolean } | null>(null);
  const [adding, setAdding] = useState(false);
  const working = connections.filter((c) => c.ok);
  const check = (target: Offered, draft: Draft) => {
    setPhase({ at: 'checking', offered: target });
    const reuse = made && (made.fresh || connections.find((c) => c.id === made.id)?.auth === draft.way) ? made.id : null;
    saveAndCheck(draft, target, reuse, (id) => setMade({ id, fresh: true }))
      .then((done) => setPhase({ at: 'done', offered: target, draft, done }))
      .catch((e: Error) => { notify(e.message); setPhase({ at: 'form', offered: target, draft }); });
  };
  const other = () => {
    const drop = made?.fresh ? made.id : null;
    setMade(null);
    setPhase({ at: 'pick' });
    if (drop) void api(`/connections/${drop}`, 'DELETE').catch((e: Error) => notify(e.message));
  };
  if (phase.at === 'done' && phase.done.ok) return <Connected name={nameOf(t, phase.offered)} detail={phase.done.detail} />;
  if (phase.at === 'done') return <Failed done={phase.done} onFix={() => setPhase({ at: 'form', offered: phase.offered, draft: phase.draft })} onOther={other} />;
  if (phase.at === 'checking') return <div className="intro-card intro-checking" role="status"><LeadBlob size={CHECKING_DUCK} busy saying="" /><span><Text weight="semibold">{t.firstRun.checking(nameOf(t, phase.offered))}</Text><Text type="supporting" color="secondary">{t.firstRun.checkingNote}</Text></span></div>;
  if (phase.at === 'form') return <KeyForm key={phase.offered.id} offered={phase.offered} kept={phase.draft} made={made?.id ?? null} locked={!!made?.fresh} onBack={other} onCheck={(draft) => check(phase.offered, draft)} onAccount={reload} notify={notify} />;
  if (working.length && !adding) return <Working connections={working} onAnother={() => setAdding(true)} />;
  if (!offered) return <Text color="secondary">{t.common.loading}</Text>;
  const pick = (p: Offered) => {
    const waiting = connections.find((c) => c.provider === p.id && !c.ok);
    setMade(waiting ? { id: waiting.id, fresh: false } : null);
    setPhase({ at: 'form', offered: p });
  };
  return <Picker offered={offered} onPick={pick} />;
}

export function ModelStep({ connections, nav, notify }: { connections: Connection[]; nav: StepMoves; notify: Notify }) {
  const t = useT();
  const done = connections.some((c) => c.ok);
  return (
    <>
      <ModelBody connections={connections} notify={notify} />
      <StepNav nav={{ onBack: nav.onBack, onLater: done ? null : nav.onNext, next: done ? { label: t.firstRun.onboard.next, onClick: nav.onNext } : null }} />
    </>
  );
}
