import { useCallback, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { CUSTOM_PROVIDER } from '../../../server/src/agents/providers.shared';
import type { LocalModelRow } from '../../../server/src/local/local.shared';
import type { Way } from '../../../server/src/shapes/ways.shared';
import { api, type Connection } from '../platform/api';
import { NavIcon } from '../platform/icons';
import { useT, type Dict } from '../platform/i18n';
import { ServiceIcon } from '../platform/ServiceIcon';
import { complete, draftFor, isFailure, nameOf, saveAndCheck, useOffered, WayChoice, WayFields, type Done, type Draft, type Offered } from '../settings/Models';
import { ModelChips } from './ModelChips';
import { onePerVendor, quickWayOf } from './firstRunScreens';
import { IntroRow, type RowState } from './IntroRow';
import { runLocal, setupJob, useLocalCatalog, useLocalJobs } from '../settings/localHooks';
import { jobLine, sizeOf } from '../settings/LocalModels';
import { findAt } from '../settings/OwnAddress';

const COMPUTER_ICON = 'computer';
const offerLine = (t: Dict, row: LocalModelRow) => (row.downloaded ? t.firstRun.local.lineDownloaded(row.name) : t.firstRun.local.line(row.name, sizeOf(t, row.download_bytes)));

function LocalRow({ n, notify }: { n: number; notify: Notify }) {
  const t = useT();
  const [catalog] = useLocalCatalog(notify);
  const job = setupJob(useLocalJobs(notify));
  const picked = catalog?.models.find((row) => row.recommended);
  if (!picked && !job) return null;
  const words = t.firstRun.local;
  const stopped = job && (job.status === 'paused' || job.status === 'failed');
  const line = !job ? (picked ? offerLine(t, picked) : '') : job.status === 'failed' ? words.failed(job.error) : job.status === 'paused' ? words.resume(jobLine(t, job)) : jobLine(t, job);
  const pick = () => { void (stopped ? runLocal('local.job_resume', { id: job.id }) : runLocal('local.setup', picked ? { model_id: picked.id } : {})).catch((e: Error) => notify(e.message)); };
  return <IntroRow glyph={<ServiceIcon icon={COMPUTER_ICON} name={words.name} />} name={words.name} line={line} state={{ busy: job?.status === 'running', isDisabled: job?.status === 'running', n }} onPick={pick} />;
}

type Notify = (m: string) => void;
type Phase = { at: 'pick' } | { at: 'form'; offered: Offered; draft?: Draft } | { at: 'checking'; offered: Offered } | { at: 'failed'; offered: Offered; draft: Draft; done: Done };

const foundLine = (t: Dict, p: Offered) => (p.account?.signedIn ? t.firstRun.foundLogin(p.name) : p.found ? t.firstRun.foundServer(p.name) : p.env_key ? t.firstRun.foundEnv(p.env_key) : '');
const wayLine = (t: Dict, p: Offered, way: Way) => (way === 'local' && p.account && !p.account.installed ? t.firstRun.wayNotInstalled(t.models.ways[way].label) : t.models.ways[way].label);
const pitchOf = (t: Dict, p: Offered) => (p.id === CUSTOM_PROVIDER ? t.models.customHint : p.ways.map((way) => wayLine(t, p, way)).join(' · '));
const firstWay = (p: Offered): Way => (p.account?.signedIn && p.ways.includes('local') ? 'local' : p.ways.find((way) => way !== 'local') ?? p.ways[0] ?? 'local');

async function quickDraft(t: Dict, offered: Offered, way: Way): Promise<Draft> {
  const draft = { ...draftFor(t, offered, way), from_env: way === 'api_key' };
  if (way !== 'endpoint') return draft;
  const found = await findAt(draft.base_url);
  return found.found ? { ...draft, base_url: found.base_url, models: found.models.join(', ') } : draft;
}

function ProviderRow({ offered, line, state, onPick }: { offered: Offered; line: string; state: RowState; onPick: () => void }) {
  const t = useT();
  const name = nameOf(t, offered);
  return <IntroRow glyph={<ServiceIcon icon={offered.icon} name={name} />} name={name} line={state.busy ? t.firstRun.checking(name) : line} state={state} onPick={onPick} />;
}

function Providers({ offered, onPick }: { offered: Offered[]; onPick: (p: Offered) => void }) {
  const t = useT();
  const [all, setAll] = useState(false);
  const main = offered.filter((p) => p.popular);
  const more = offered.filter((p) => !p.popular);
  return (
    <>
      {[...main, ...(all ? more : [])].map((p, i) => <ProviderRow key={p.id} offered={p} line={pitchOf(t, p)} state={{ busy: false, isDisabled: false, n: i }} onPick={() => onPick(p)} />)}
      {more.length > 0 && (
        <button type="button" className="intro-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t.firstRun.fewerProviders : t.firstRun.otherProviders}<NavIcon name={all ? 'up' : 'down'} />
        </button>
      )}
    </>
  );
}

function KeyForm({ offered, kept, onBack, onCheck, onAccount, notify }: { offered: Offered; kept: Draft | undefined; onBack: () => void; onCheck: (draft: Draft) => void; onAccount: () => void; notify: Notify }) {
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
      <WayChoice ways={offered.ways} draft={draft} set={set} />
      <WayFields offered={offered} draft={draft} set={set} kept={false} plain onAccount={onAccount} notify={notify} />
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

function Working({ connections, onNext }: { connections: Connection[]; onNext: () => void }) {
  const t = useT();
  return (
    <div className="intro-card intro-working">
      <span className="intro-overline">{t.firstRun.working}</span>
      <div className="intro-chips"><ModelChips connections={connections} /></div>
      <div className="intro-actions"><Button variant="primary" label={t.firstRun.next} onClick={onNext} /></div>
    </div>
  );
}

function useConnect(onConnected: () => void, notify: Notify) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>({ at: 'pick' });
  const [made, setMade] = useState<string | null>(null);
  const check = (offered: Offered, draft: Draft) => {
    setPhase({ at: 'checking', offered });
    saveAndCheck(draft, offered, made, setMade)
      .then((done) => { if (done.ok) { setPhase({ at: 'pick' }); onConnected(); } else setPhase({ at: 'failed', offered, draft, done }); })
      .catch((e: Error) => { notify(e.message); setPhase({ at: 'form', offered, draft }); });
  };
  const quick = (offered: Offered, way: Way) => {
    setPhase({ at: 'checking', offered });
    quickDraft(t, offered, way).then((draft) => check(offered, draft)).catch(() => setPhase({ at: 'form', offered }));
  };
  const other = () => {
    if (made) void api(`/connections/${made}`, 'DELETE').catch((e: Error) => notify(e.message));
    setMade(null);
    setPhase({ at: 'pick' });
  };
  return { phase, setPhase, check, quick, other };
}

export function ModelScreen({ connections, onNext, notify }: { connections: Connection[]; onNext: () => void; notify: Notify }) {
  const t = useT();
  const [offered, reload] = useOffered();
  const { phase, setPhase, check, quick, other } = useConnect(onNext, notify);
  const [more, setMore] = useState(false);
  const working = connections.filter((c) => c.ok);
  if (phase.at === 'failed') return <Failed done={phase.done} onFix={() => setPhase({ at: 'form', offered: phase.offered, draft: phase.draft })} onOther={other} />;
  if (phase.at === 'form') return <KeyForm key={phase.offered.id} offered={phase.offered} kept={phase.draft} onBack={other} onCheck={(draft) => check(phase.offered, draft)} onAccount={reload} notify={notify} />;
  if (working.length && phase.at === 'pick') return <Working connections={working} onNext={onNext} />;
  if (!offered) return <span className="intro-wait"><Spinner size="sm" /><Text color="secondary">{t.firstRun.looking}</Text></span>;
  const found = onePerVendor(offered.filter((p) => quickWayOf(p)));
  const checking = phase.at === 'checking' ? phase.offered.id : '';
  const pick = (p: Offered) => { const way = quickWayOf(p); if (way) quick(p, way); else setPhase({ at: 'form', offered: p }); };
  return (
    <div className="intro-card intro-rows" role="list" aria-label={t.firstRun.providersAria}>
      {found.length > 0 && <span className="intro-overline">{t.firstRun.found}</span>}
      {found.map((p, i) => <ProviderRow key={p.id} offered={p} line={foundLine(t, p)} state={{ busy: checking === p.id, isDisabled: !!checking, n: i }} onPick={() => pick(p)} />)}
      <LocalRow n={found.length} notify={notify} />
      {found.length > 0 && !more && <button type="button" className="intro-more" aria-expanded={false} onClick={() => setMore(true)}>{t.firstRun.otherWays}<NavIcon name="down" /></button>}
      {(found.length === 0 || more) && <Providers offered={offered.filter((p) => !found.includes(p))} onPick={pick} />}
    </div>
  );
}
