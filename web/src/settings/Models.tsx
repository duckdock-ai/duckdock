import type { Way } from '../../../server/src/shapes/ways.shared';
import { ServiceModels } from './ServiceModels';
import { MODEL_CHECKER_MARK, ModelTool } from '../platform/ModelTool';
import { SettingGroup } from '../platform/SettingRows';
import { LocalModels } from './LocalModels';
import { useLocalCatalog, useLocalServer } from './localHooks';
import { ModelPropertiesBlock } from './ModelProperties';
import { OwnAddressDialog } from './OwnAddress';
import { EngineRow, ThisComputerRow } from './ThisComputer';
import { useCallback, useEffect, useState } from 'react';
import { Catalog, ConnectedHead } from './Catalog';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { AdminKeyField, BudgetFields, budgetBody, budgetDraftOf, SpendLine, UsageFact, type BudgetDraft } from './ConnectionSpend';
import { CUSTOM_PROVIDER, DUCKDOCK_RUNTIME, OPENAI_COMPATIBLE, leftOf, type Failure, type PlanUsage, type ProviderSpec } from '../../../server/src/agents/providers.shared';
import { api, type Agent, type Connection, type LeadPlace, type Runtime } from '../platform/api';
import { agentModelLabel } from '../platform/ModelPick';
import { useModelNames } from '../platform/useModels';
import { useT, type Dict } from '../platform/i18n';
import { ServiceIcon } from '../platform/ServiceIcon';
import { AccountCard, useSignIns, type Account } from '../projects/Accounts';

export interface Offered extends ProviderSpec { account: Account | null; found: boolean; env_key: string }
type Notify = (m: string) => void;

export const useOffered = () => useSignIns<Offered>('/model-providers');

export const nameOf = (t: Dict, p: Pick<ProviderSpec, 'id' | 'name'>) => (p.id === CUSTOM_PROVIDER ? t.models.custom : p.name);
const stateOf = (c: Connection) => (c.ok ? (c.limited_until ? 'limited' : 'ok') : c.checked ? 'failed' : 'unchecked');
const DOT = { ok: 'success', limited: 'warning', failed: 'error', unchecked: 'warning' } as const;
const clock = (t: Dict, at: number) => new Date(at).toLocaleString(t.time.locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const isFailure = (t: Dict, reason: string): reason is Failure => Object.hasOwn(t.models.failures, reason);
const stateText = (t: Dict, c: Connection) => (c.ok && c.limited_until ? t.models.limitedUntil(clock(t, c.limited_until)) : stateOf(c) === 'failed' ? t.models.failures[isFailure(t, c.reason) ? c.reason : 'unknown'].label : t.connections[c.ok ? 'ok' : 'unchecked']);
const whatNext = (t: Dict, c: Connection) => (stateOf(c) === 'failed' ? t.models.failures[isFailure(t, c.reason) ? c.reason : 'unknown'].fix : '');
const accessLine = (t: Dict, c: Connection) => (c.auth === 'endpoint' ? `${c.base_url} · ${c.models}` : c.auth === 'local' && c.ok && c.detail ? `${t.models.ways.local.label} · ${c.detail}` : t.models.ways[c.auth].label);

export interface Draft { name: string; way: Way; secret: string; base_url: string; models: string; budget: BudgetDraft; admin_secret: string; from_env: boolean; own_account: boolean; own_signed_in: boolean; runs_here: boolean }

interface WayProps { offered: Offered | undefined; draft: Draft; set: (f: Partial<Draft>) => void; saved?: string; own?: boolean; plain?: boolean; onAccount: () => void; notify: Notify }

function OwnAccount({ id, onSignedIn, notify }: { id: string; onSignedIn: (signedIn: boolean) => void; notify: Notify }) {
  const t = useT();
  const [list, reload] = useSignIns<Account>(`/auth?connection=${id}`);
  const account = list?.[0];
  const signedIn = !!account?.signedIn;
  useEffect(() => onSignedIn(signedIn), [signedIn, onSignedIn]);
  if (!account) return <Text color="secondary">{t.common.loading}</Text>;
  return <AccountCard account={account} at={id} onChange={reload} notify={notify} />;
}

function LocalWay({ offered, draft, set, saved, own, plain, onAccount, notify }: WayProps) {
  const t = useT();
  const signedIn = useCallback((own_signed_in: boolean) => set({ own_signed_in }), [set]);
  if (saved && own) return <OwnAccount id={saved} onSignedIn={signedIn} notify={notify} />;
  return (
    <>
      {offered?.signIn === 'claude' && !saved && !plain && <Switch label={t.models.ownAccount} description={t.models.ownAccountHint} value={draft.own_account} onChange={(own_account) => set({ own_account })} />}
      {draft.own_account && <Text type="supporting" color="secondary">{t.models.ownAccountNext}</Text>}
      {!draft.own_account && (offered?.account ? <AccountCard account={offered.account} onChange={onAccount} notify={notify} /> : <Text type="supporting" color="secondary">{t.models.ways.local.hint}</Text>)}
    </>
  );
}

export function WayFields({ offered, draft, set, kept, saved, own, plain, onAccount, notify }: WayProps & { kept: boolean }) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const askServer = () => {
    setAsking(true);
    api<string[]>('/model-endpoints/models', 'POST', { base_url: draft.base_url.trim(), secret: draft.secret.trim(), id: saved })
      .then((ids) => set({ models: ids.join(', ') })).catch((e: Error) => notify(e.message)).finally(() => setAsking(false));
  };
  if (draft.way === 'local') return <LocalWay offered={offered} draft={draft} set={set} saved={saved} own={own} plain={plain} onAccount={onAccount} notify={notify} />;
  const secret = <TextInput label={t.models.secretOf[draft.way]} description={draft.way === 'endpoint' ? t.models.keyOptional : t.connections.secretNote} type="password" value={draft.secret} onChange={(secret) => set({ secret })} placeholder={kept ? t.connections.secretKept : ''} />;
  if (draft.way !== 'endpoint') return <>{offered?.env_key && !saved && <Switch label={t.models.fromEnv(offered.env_key)} description={t.models.fromEnvHint} value={draft.from_env} onChange={(from_env) => set({ from_env })} />}{!draft.from_env && secret}{offered?.site && <a className="model-site" href={offered.site} target="_blank" rel="noreferrer">{t.models.whereKey(offered.name)}</a>}</>;
  return (
    <>
      <TextInput label={t.models.address} description={offered?.onThisMachine ? (offered.found ? t.models.serverFound : t.models.serverSilent) : t.models.addressHint[offered?.runtime === DUCKDOCK_RUNTIME ? 'openai' : 'anthropic']} value={draft.base_url} onChange={(base_url) => set({ base_url })} placeholder="https://api.example.com" />
      {secret}
      <div className="row model-ids">
        <div className="grow"><TextInput label={t.models.modelIds} description={t.models.modelIdsHint} value={draft.models} onChange={(models) => set({ models })} placeholder="model-a, model-b" /></div>
        <Button size="sm" label={t.models.askServer} isLoading={asking} isDisabled={asking || !draft.base_url.trim()} onClick={askServer} />
      </div>
      <Switch label={t.models.runsHere} description={t.models.runsHereHint} value={draft.runs_here} onChange={(runs_here) => set({ runs_here })} />
    </>
  );
}

interface AgentsSeen { list: Agent[]; lead: LeadPlace | null | undefined }
function AgentsThrough({ id, runtimes, agents, notify }: { id: string; runtimes: string[]; agents: AgentsSeen; notify: Notify }) {
  const t = useT();
  const names = useModelNames('', agents.lead?.connection_id ?? null);
  const fitting = agents.list.filter((a) => !a.runtime || runtimes.includes(a.runtime));
  if (!fitting.length) return null;
  const put = (agent: Agent, on: boolean) => { void api(`/agents/${agent.id}`, 'PATCH', { connection_id: on ? id : null }).catch((e: Error) => notify(e.message)); };
  return (
    <div className="model-agents">
      <Text weight="semibold">{t.models.agentsThrough}</Text>
      <Text type="supporting" color="secondary">{t.models.agentsThroughHint}</Text>
      {fitting.map((a) => <Switch key={a.id} label={a.name} description={agentModelLabel(t, agents.lead, a, names)} value={a.connection_id === id} onChange={(on) => put(a, on)} />)}
    </div>
  );
}

export const complete = (d: Draft, offered: Offered | undefined, kept: boolean) => {
  if (!d.name.trim()) return false;
  if (d.way === 'local') return d.own_account ? true : !!offered?.account?.signedIn;
  if (d.way === 'endpoint') return !!d.base_url.trim() && !!d.models.trim();
  return kept || d.from_env || !!d.secret.trim();
};
export const bodyOf = (d: Draft) => ({ name: d.name.trim(), auth: d.way, own_account: d.way === 'local' && d.own_account, from_env: d.way === 'api_key' && d.from_env, secret: d.secret.trim(), base_url: d.base_url.trim(), models: d.models.trim(), runs_here: d.way === 'endpoint' && d.runs_here, budget: budgetBody(d.budget), ...(d.admin_secret.trim() ? { admin_secret: d.admin_secret.trim() } : {}) });

type Outcome = { phase: 'form' } | { phase: 'testing' } | { phase: 'done'; ok: boolean; id: string; reason: string; detail: string };

export type Done = Extract<Outcome, { phase: 'done' }>;

export function WayChoice({ ways, draft, set }: { ways: Way[]; draft: Draft; set: (f: Partial<Draft>) => void }) {
  const t = useT();
  if (ways.length < 2) return null;
  return (
    <div className="model-ways" role="radiogroup" aria-label={t.connections.auth}>
      {ways.map((way) => (
        <button key={way} type="button" role="radio" aria-checked={draft.way === way} className={draft.way === way ? 'active' : ''} onClick={() => set({ way, secret: '' })}>
          <Text weight="semibold">{t.models.ways[way].label}</Text>
          <Text type="supporting" color="secondary">{t.models.ways[way].hint}</Text>
        </button>
      ))}
    </div>
  );
}

export const draftFor = (t: Dict, offered: Offered, way: Way): Draft => ({ name: nameOf(t, offered), way, secret: '', base_url: offered.baseUrl ?? '', models: '', budget: budgetDraftOf(undefined), admin_secret: '', from_env: false, own_account: false, own_signed_in: false, runs_here: false });
export const createConnection = (draft: Draft, offered: Offered) => api<{ id: string }>('/connections', 'POST', { ...bodyOf(draft), runtime: offered.runtime, provider: offered.id }).then((c) => c.id);
export function saveAndCheck(draft: Draft, offered: Offered, made: string | null, onMade: (id: string) => void): Promise<Done> {
  const saved = made ? api(`/connections/${made}`, 'PATCH', bodyOf(draft)).then(() => made) : createConnection(draft, offered).then((id) => { onMade(id); return id; });
  return saved.then((id) => api<{ ok: boolean; detail: string; reason: string }>(`/connections/${id}/check`, 'POST').then((r): Done => ({ phase: 'done', id, ...r })));
}

function ConnectResult({ outcome, runtime, agents, onClose, onFix, notify }: { outcome: Done; runtime: string; agents: AgentsSeen; onClose: () => void; onFix: () => void; notify: Notify }) {
  const t = useT();
  const drop = (id: string) => { void api(`/connections/${id}`, 'DELETE').then(onClose).catch((e: Error) => notify(e.message)); };
  const failure = outcome.ok ? null : t.models.failures[isFailure(t, outcome.reason) ? outcome.reason : 'unknown'];
  return (
    <>
      {outcome.ok && (
          <>
            <div className="model-result ok"><Text weight="semibold">{t.models.verified}</Text><Text type="supporting" color="secondary">{outcome.detail || t.models.verifiedHint}</Text></div>
            <AgentsThrough id={outcome.id} runtimes={[runtime]} agents={agents} notify={notify} />
            <div className="row end"><Button variant="primary" label={t.models.done} onClick={onClose} /></div>
          </>
        )}
      {failure && (
          <>
            <div className="model-result failed"><Text weight="semibold">{failure.label}</Text><Text type="supporting">{failure.fix}</Text>{outcome.detail && <Text type="supporting" color="secondary" wordBreak="break-word">{outcome.detail}</Text>}<Text type="supporting" color="secondary">{t.models.notUsedYet}</Text></div>
            <div className="row end"><Button variant="ghost" label={t.models.dropIt} onClick={() => drop(outcome.id)} /><Button label={t.models.keepIt} onClick={onClose} /><Button variant="primary" label={t.models.fixIt} onClick={() => onFix()} /></div>
          </>
        )}
    </>
  );
}

function ConnectDialog({ offered, agents, onClose, onAccount, notify }: { offered: Offered; agents: AgentsSeen; onClose: () => void; onAccount: () => void; notify: Notify }) {
  const t = useT();
  const first = offered.ways[0] ?? 'local';
  const [draft, setDraft] = useState<Draft>(() => draftFor(t, offered, first));
  const [made, setMade] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome>({ phase: 'form' });
  const set = useCallback((f: Partial<Draft>) => setDraft((d) => ({ ...d, ...f })), []);
  const awaitsSignIn = draft.way === 'local' && draft.own_account && !draft.own_signed_in;
  const connect = () => {
    if (awaitsSignIn && !made) { void createConnection(draft, offered).then(setMade).catch((e: Error) => notify(e.message)); return; }
    setOutcome({ phase: 'testing' });
    saveAndCheck(draft, offered, made, setMade)
      .then(setOutcome)
      .catch((e: Error) => { notify(e.message); setOutcome({ phase: 'form' }); });
  };
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={560} maxHeight="88dvh" padding={4}>
      <DialogHeader title={t.models.connect(nameOf(t, offered))} subtitle={t.models.connectHint} onOpenChange={onClose} />
      <div className="form-body">
        {outcome.phase === 'done' && <ConnectResult outcome={outcome} runtime={offered.runtime} agents={agents} onClose={onClose} onFix={() => setOutcome({ phase: 'form' })} notify={notify} />}
        {outcome.phase !== 'done' && (
          <>
            {!made && <WayChoice ways={offered.ways} draft={draft} set={set} />}
            <WayFields offered={offered} draft={draft} set={set} kept={false} saved={made ?? undefined} own={draft.own_account} onAccount={onAccount} notify={notify} />
            <TextInput label={t.models.nameLabel} description={t.models.nameHint} value={draft.name} onChange={(name) => set({ name })} />
            <div className="row end">
              <Text type="supporting" color="secondary">{outcome.phase === 'testing' ? t.models.testing : t.models.testNote}</Text>
              <span className="spacer" />
              <Button variant="primary" label={awaitsSignIn && !made ? t.models.makeAndSignIn : t.models.connectAndTest} isLoading={outcome.phase === 'testing'} isDisabled={outcome.phase === 'testing' || !complete(draft, offered, false) || (awaitsSignIn && !!made)} onClick={connect} />
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

function PlanUsageLine({ id, checked }: { id: string; checked: number | null }) {
  const t = useT();
  const [usage, setUsage] = useState<PlanUsage | null>(null);
  useEffect(() => { api<PlanUsage>(`/connections/${id}/usage`).then(setUsage).catch(() => setUsage(null)); }, [id, checked]);
  if (!usage || (!usage.failed && !usage.windows.length)) return null;
  if (usage.failed) return <div className="model-usage"><Text type="supporting" color="secondary">{t.models.usageFailed}</Text></div>;
  return (
    <div className="model-usage">
      {usage.windows.map((w) => { const named = w.model ? t.models.usageOfModel(t.models.usageWindows[w.label], w.model) : t.models.usageWindows[w.label]; return (
        <UsageFact key={named} label={named} left={leftOf(w)} value={t.models.usageLeft(leftOf(w))} under={w.resets ? t.models.usageResets(clock(t, w.resets)) : undefined} />
      ); })}
    </div>
  );
}

export function TuneButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const t = useT();
  return <Button size="sm" variant="ghost" label={open ? t.models.tuneClose : t.models.tune} aria-expanded={open} onClick={onToggle} />;
}

interface EditProps { current: Connection; offered: Offered | undefined; draft: Draft; set: (f: Partial<Draft>) => void; agents: AgentsSeen; onAccount: () => void; onSave: () => void; onRemove: () => void; onDropAdmin: () => void; notify: Notify }

function ConnectionEdit({ current, offered, draft, set, agents, onAccount, onSave, onRemove, onDropAdmin, notify }: EditProps) {
  const t = useT();
  const tunable = current.auth === 'endpoint' && current.runtime === DUCKDOCK_RUNTIME;
  return (
    <div className="form-body model-row-edit">
      <WayFields offered={offered} draft={draft} set={set} kept={current.has_secret} saved={current.id} own={current.own_account} onAccount={onAccount} notify={notify} />
      <TextInput label={t.models.nameLabel} value={draft.name} onChange={(name) => set({ name })} />
      <BudgetFields way={draft.way} draft={draft.budget} set={(budget) => set({ budget })} />
      <AdminKeyField way={draft.way} site={offered?.adminKeys} value={draft.admin_secret} onChange={(admin_secret) => set({ admin_secret })} kept={current.has_admin_secret} onRemove={onDropAdmin} />
      {tunable && <ModelPropertiesBlock id={current.id} models={current.models} notify={notify} />}
      <AgentsThrough id={current.id} runtimes={current.runtimes} agents={agents} notify={notify} />
      <Text type="supporting" color="secondary">
        {current.checked ? t.connections.checkedAt(new Date(current.checked).toLocaleString(t.time.locale, { dateStyle: 'short', timeStyle: 'short' })) : ''}{current.checked && current.version ? ' · ' : ''}
        {current.version ? t.connections.version(current.version) : ''}
      </Text>
      <div className="row end"><Button variant="ghost" label={t.models.disconnect} onClick={onRemove} /><Button variant="primary" label={t.common.save} isDisabled={!complete(draft, offered, current.has_secret) && draft.way !== 'local'} onClick={onSave} /></div>
    </div>
  );
}

function ConnectionRow({ current, offered, agents, onAccount, notify }: { current: Connection; offered: Offered | undefined; agents: AgentsSeen; onAccount: () => void; notify: Notify }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [draft, setDraft] = useState<Draft>({ name: current.name, way: current.auth, secret: '', base_url: current.base_url, models: current.models, budget: budgetDraftOf(current.spend), admin_secret: '', from_env: false, own_account: current.own_account, own_signed_in: false, runs_here: current.runs_here === 1 });
  const set = useCallback((f: Partial<Draft>) => setDraft((d) => ({ ...d, ...f })), []);
  const check = () => { setChecking(true); return api(`/connections/${current.id}/check`, 'POST').catch((e: Error) => notify(e.message)).finally(() => setChecking(false)); };
  const save = () => { void api(`/connections/${current.id}`, 'PATCH', bodyOf(draft)).then(() => { set({ secret: '', admin_secret: '' }); notify(t.connections.saved); return check(); }).catch((e: Error) => notify(e.message)); };
  const dropAdmin = () => { void api(`/connections/${current.id}`, 'PATCH', { admin_secret: null }).then(() => notify(t.connections.saved)).catch((e: Error) => notify(e.message)); };
  const remove = () => { void api(`/connections/${current.id}`, 'DELETE').catch((e: Error) => notify(e.message)); };
  const state = stateOf(current);
  return (
    <section className={`model-row ${state}`} aria-label={current.name}>
      <div className="model-row-head">
        <button type="button" className="model-row-name" aria-expanded={open} onClick={() => setOpen(!open)}>
          <ServiceIcon icon={offered?.icon} name={current.name} />
          <span className="plugin-text"><Text weight="semibold" maxLines={1}>{current.name}</Text><Text type="supporting" color="secondary" maxLines={1}>{accessLine(t, current)}</Text></span>
        </button>
        <StatusDot variant={checking ? 'warning' : DOT[state]} isPulsing={checking} label={stateText(t, current)} />
        <Text weight="medium">{checking ? t.connections.checking : stateText(t, current)}</Text>
        <Button size="sm" label={t.connections.check} isDisabled={checking} onClick={() => { void check(); }} />
        <TuneButton open={open} onToggle={() => setOpen(!open)} />
      </div>
      {(state === 'ok' || state === 'limited') && <PlanUsageLine id={current.id} checked={current.checked} />}
      <SpendLine spend={current.spend} name={current.name} costsOf={current.has_admin_secret ? { id: current.id, checked: current.checked } : undefined} />
      {state === 'limited' && <div className="model-row-note"><Text type="supporting">{t.models.limitedNote}</Text></div>}
      {state === 'failed' && !checking && <div className="model-row-note"><Text type="supporting">{whatNext(t, current)}</Text>{current.detail && <Text type="supporting" color="secondary" wordBreak="break-word">{current.detail}</Text>}</div>}
      {open && <ConnectionEdit current={current} offered={offered} draft={draft} set={set} agents={agents} onAccount={onAccount} onSave={save} onRemove={remove} onDropAdmin={dropAdmin} notify={notify} />}
    </section>
  );
}

const throughCatalog = (p: Offered) => !p.onThisMachine && p.id !== OPENAI_COMPATIBLE;

function useThisComputer(connections: Connection[], notify: Notify) {
  const [server] = useLocalServer(notify);
  const [catalog] = useLocalCatalog(notify);
  const here = server?.connection_id ? connections.find((c) => c.id === server.connection_id) : undefined;
  const served = server?.models.find((one) => !one.refused)?.id ?? null;
  const serving = server?.status === 'running' ? (server.chat_model ?? served) : null;
  return { server, catalog, here, serving };
}

const foundLine = (t: Dict, p: Offered) => (p.account?.signedIn ? t.models.signedInAs(p.account.detail || p.name) : p.found ? t.models.serverFound : p.env_key ? t.models.envKeyFound(p.env_key) : '');

export function ModelsPanel({ connections, agents: list, lead, runtimes, notify }: { connections: Connection[]; agents: Agent[]; lead: LeadPlace | null | undefined; runtimes: Runtime[]; notify: Notify }) {
  const t = useT();
  const agents = { list, lead };
  const [offered, reload] = useOffered();
  const [adding, setAdding] = useState<string | null>(null);
  const { server, catalog, here, serving } = useThisComputer(connections, notify);
  const target = offered?.find((p) => p.id === adding);
  const ownAddress = !!target && (target.id === CUSTOM_PROVIDER || !!target.onThisMachine);
  return (
    <div className="panel-body">
      <ConnectedHead emptyHint={t.models.noneHint} isEmpty={!connections.length} />
      {here && server && <ThisComputerRow connection={here} server={server} catalog={catalog} chatModel={server.chat_model ?? ''} notify={notify} />}
      {here && server && <EngineRow server={server} notify={notify} />}
      {connections.filter((c) => c !== here).map((c) => <ConnectionRow key={c.id} current={c} offered={offered?.find((p) => p.id === c.provider)} agents={agents} onAccount={reload} notify={notify} />)}
      <LocalModels catalog={catalog} runningModel={here ? serving : null} connections={connections} notify={notify} />
      {!offered && <Text color="secondary">{t.common.loading}</Text>}
      <Catalog title={t.models.add} search={t.models.search} onPick={setAdding} entries={(offered ?? []).filter(throughCatalog).map((p) => ({ id: p.id, icon: p.icon, name: nameOf(t, p), popular: p.popular, found: foundLine(t, p), hint: p.id === CUSTOM_PROVIDER ? t.models.customHint : p.ways.map((way) => t.models.ways[way].label).join(' · ') }))} />
      <ServiceModels connections={connections} runtimes={runtimes} notify={notify} />
      <SettingGroup mark={MODEL_CHECKER_MARK} title={t.steps.modelTool.title} hint={t.steps.modelTool.hint}><ModelTool /></SettingGroup>
      {target && ownAddress && <OwnAddressDialog key={target.id} start={target.baseUrl ?? ''} onClose={() => setAdding(null)} notify={notify} />}
      {target && !ownAddress && <ConnectDialog key={target.id} offered={target} agents={agents} onClose={() => setAdding(null)} onAccount={reload} notify={notify} />}
    </div>
  );
}
