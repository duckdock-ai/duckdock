import { useState } from 'react';
import { HostDialog } from './HostOffer';
import { ConnectFrame } from './Catalog';
import { ConnSearch, ConnSection, type RowSpec } from './ConnectionRows';
import { RegistrySection } from './RegistryTools';
import { TOOL_PRESETS, ToolServerDialog, toolState, type ToolPreset } from './ToolServers';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { OWN_OAUTH, OWN_SERVICE, wordsIn, type ServiceCategory, type ServiceField, type ServiceSpec, type ServiceValues } from '../../../server/src/services/services.shared';
import { api, partsOf, services, type Pipeline, type ServiceConnection, type ToolServer } from '../platform/api';
import { ConnectionPanel } from './ConnectionPanel';
import { useT, type Dict } from '../platform/i18n';

type Notify = (m: string) => void;
interface Outcome { ok: boolean; detail: string; reason: string }
type Editing = { spec: ServiceSpec; current?: ServiceConnection };

export const nameOf = (t: Dict, spec: Pick<ServiceSpec, 'id' | 'name'>) => (spec.id === OWN_SERVICE ? t.services.own : spec.id === OWN_OAUTH ? t.services.ownOauth : spec.name);
export const stateOf = (c: ServiceConnection) => (c.ok ? 'ok' : c.checked ? 'failed' : 'unchecked');
export const wordsOf = (t: Dict, reason: string) => t.models.failures[Object.hasOwn(t.models.failures, reason) ? reason as keyof Dict['models']['failures'] : 'unknown'];
export const stateText = (t: Dict, c: ServiceConnection) => (stateOf(c) === 'failed' ? wordsOf(t, c.reason).label : t.connections[stateOf(c)]);

function RedirectNote({ spec, notify }: { spec: ServiceSpec; notify: Notify }) {
  const t = useT();
  const redirect = `${window.location.origin}/api/oauth/callback`;
  const copy = () => void navigator.clipboard.writeText(redirect).then(() => notify(t.services.copied));
  return (
    <>
      <div className="service-help">
        <span className="plugin-text"><Text type="supporting" color="secondary">{t.services.redirectHint}</Text><Text type="supporting" wordBreak="break-word">{redirect}</Text></span>
        <Button size="sm" label={t.services.copy} onClick={copy} />
      </div>
      {spec.oauth?.apps && <a className="model-site" href={spec.oauth.apps} target="_blank" rel="noreferrer">{t.services.whereApp(spec.name)}</a>}
    </>
  );
}

function OauthSteps({ live, busy, ready, onSignIn }: { live: ServiceConnection | undefined; busy: boolean; ready: boolean; onSignIn: () => void }) {
  const t = useT();
  return (
    <>
      {live?.ok ? <div className="model-result ok"><Text weight="semibold">{t.services.signedIn}</Text></div> : null}
      {live && !live.ok && live.signed_in && <div className="model-result failed"><Text weight="semibold">{wordsOf(t, live.reason).label}</Text>{live.detail && <Text type="supporting" color="secondary" wordBreak="break-word">{live.detail}</Text>}</div>}
      {busy && <Text type="supporting" color="secondary">{t.services.waiting}</Text>}
      <div className="row end"><span className="spacer" /><Button variant="primary" label={live?.signed_in ? t.services.signInAgain : t.services.saveAndSignIn} isDisabled={!ready} onClick={onSignIn} /></div>
    </>
  );
}

function WayChoice({ oauth, onChoose }: { oauth: boolean; onChoose: (oauth: boolean) => void }) {
  const t = useT();
  return (
    <div className="model-ways" role="radiogroup" aria-label={t.connections.auth}>
      {[false, true].map((way) => (
        <button key={String(way)} type="button" role="radio" aria-checked={oauth === way} className={oauth === way ? 'active' : ''} onClick={() => onChoose(way)}>
          <Text weight="semibold">{way ? t.services.ways.oauth : t.services.ways.key}</Text>
          <Text type="supporting" color="secondary">{way ? t.services.wayHints.oauth : t.services.wayHints.key}</Text>
        </button>
      ))}
    </div>
  );
}

function KeyNotes({ spec, outcome }: { spec: ServiceSpec; outcome: Outcome | null }) {
  const t = useT();
  if (outcome?.ok) return <div className="model-result ok"><Text weight="semibold">{t.services.verified}</Text></div>;
  return (
    <>
      {spec.site && <div className="service-help"><Text type="supporting" color="secondary">{t.services.help}</Text><a className="model-site" href={spec.site} target="_blank" rel="noreferrer">{t.models.whereKey(spec.name)}</a></div>}
      {outcome && <div className="model-result failed"><Text weight="semibold">{wordsOf(t, outcome.reason).label}</Text><Text type="supporting">{wordsOf(t, outcome.reason).fix}</Text>{outcome.detail && <Text type="supporting" color="secondary" wordBreak="break-word">{outcome.detail}</Text>}</div>}
    </>
  );
}

function FieldInputs({ fields, values, kept, onChange }: { fields: ServiceField[]; values: ServiceValues; kept: boolean; onChange: (key: ServiceField['key'], value: string) => void }) {
  const t = useT();
  return (
    <>
      {fields.map((f) => (
        <TextInput
          key={f.key} label={t.services.fields[f.key]} type={f.secret ? 'password' : 'text'} value={values[f.key] ?? ''} onChange={(v) => onChange(f.key, v)}
          placeholder={kept && f.secret ? t.connections.secretKept : f.placeholder ?? ''} description={f.secret ? t.connections.secretNote : undefined}
        />
      ))}
    </>
  );
}

function DialogFoot({ done, canSave, busy, ready, onRemove, onSave, onClose }: { done: boolean; canSave: boolean; busy: boolean; ready: boolean; onRemove?: () => void; onSave: () => void; onClose: () => void }) {
  const t = useT();
  return (
    <div className="row end">
      {onRemove && <Button variant="ghost" label={t.models.disconnect} onClick={onRemove} />}
      <span className="spacer" />
      {done && <Button variant="primary" label={t.models.done} onClick={onClose} />}
      {!done && canSave && <Button variant="primary" label={t.models.connectAndTest} isLoading={busy} isDisabled={busy || !ready} onClick={onSave} />}
    </div>
  );
}

const onlyOauth = (spec: ServiceSpec) => spec.oauth?.fields === spec.fields;
const hasBothWays = (spec: ServiceSpec) => !!spec.oauth && !onlyOauth(spec);
const shownFields = (spec: ServiceSpec, oauth: boolean) => (oauth && spec.oauth ? spec.oauth.fields : spec.fields);
const filledIn = (name: string, fields: ServiceField[], values: ServiceValues, kept: boolean) => !!name.trim() && fields.every((f) => values[f.key]?.trim() || f.fallback || (kept && f.secret));
async function signInTab(store: () => Promise<{ id: string }>) {
  const tab = window.open('', '_blank');
  try {
    const { id } = await store();
    const { url } = await api<{ url: string }>(`/services/${id}/authorize`, 'POST', { origin: window.location.origin });
    if (tab) tab.location.href = url;
  } catch (e) { tab?.close(); throw e; }
}
type Stored = Outcome & { id: string; shared?: boolean };
export interface Made { id: string; name: string; shared: boolean }
const stored = (id: string | undefined, body: { service: string; name: string; values: Record<string, string> }): Promise<Stored> =>
  (id ? api<Outcome>(`/services/${id}`, 'PATCH', body).then((r) => ({ ...r, id })) : api<Stored>('/services', 'POST', body));

interface FormProps { editing: Editing; connections: ServiceConnection[]; onClose: () => void; onMade?: (connection: Made) => void; notify: Notify; removable?: boolean; preset?: ServiceValues; defaultName?: string }
const startOf = (editing: Editing, fallbackName: string, preset: ServiceValues | undefined) => (editing.current ? { name: editing.current.name, values: editing.current.values } : { name: fallbackName, values: preset ?? {} });
export function ServiceForm({ editing, connections, onClose, onMade, notify, removable = true, preset, defaultName }: FormProps) {
  const t = useT();
  const { spec, current } = editing;
  const [start] = useState(() => startOf(editing, defaultName ?? nameOf(t, spec), preset));
  const [name, setName] = useState(start.name);
  const [values, setValues] = useState<ServiceValues>(start.values);
  const [oauth, setOauth] = useState(current ? current.oauth : onlyOauth(spec));
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [made, setMade] = useState(current?.id);
  const live = connections.find((c) => c.id === made);
  const fields = shownFields(spec, oauth);
  const ready = filledIn(name, fields, values, !!made);
  const sent = Object.fromEntries(fields.map((f) => [f.key, values[f.key] ?? '']));
  const store = () => stored(made, { service: spec.id, name, values: sent }).then((r) => { setMade(r.id); onMade?.({ id: r.id, name: name.trim(), shared: r.shared ?? current?.shared ?? true }); return r; });
  const save = () => { setBusy(true); store().then(setOutcome).catch((e: Error) => notify(e.message)).finally(() => setBusy(false)); };
  const signIn = () => { setBusy(true); signInTab(store).catch((e: Error) => { setBusy(false); notify(e.message); }); };
  const remove = () => { if (made) void api(`/services/${made}`, 'DELETE').then(onClose).catch((e: Error) => notify(e.message)); };
  const choose = (next: boolean) => { setOauth(next); setValues({}); setOutcome(null); };
  return (
    <>
        {hasBothWays(spec) && !made && <WayChoice oauth={oauth} onChoose={choose} />}
        {oauth ? <RedirectNote spec={spec} notify={notify} /> : <KeyNotes spec={spec} outcome={outcome} />}
        <FieldInputs fields={fields} values={values} kept={!!made} onChange={(key, v) => setValues((all) => ({ ...all, [key]: v }))} />
        <TextInput label={t.models.nameLabel} description={t.models.nameHint} value={name} onChange={setName} />
        {oauth && <OauthSteps live={live} busy={busy && !live?.ok} ready={ready} onSignIn={signIn} />}
        <DialogFoot done={oauth ? !!live?.ok : !!outcome?.ok} canSave={!oauth} busy={busy} ready={ready} onRemove={made && removable ? remove : undefined} onSave={save} onClose={onClose} />
    </>
  );
}

export function ServiceDialog(props: FormProps) {
  const t = useT();
  return <ConnectFrame name={nameOf(t, props.editing.spec)} hint={t.services.dialogHint} onClose={props.onClose}><ServiceForm {...props} /></ConnectFrame>;
}

type Opened = { spec: ServiceSpec; current?: ServiceConnection } | { tool: true; id?: string; preset?: ToolPreset };
const TOOL = 'tools:';
const when = (t: Dict, at: number | null) => (at ? t.connections.checkedAt(new Date(at).toLocaleString(t.time.locale, { dateStyle: 'short', timeStyle: 'short' })) : '');

const SUGGESTED = ['github', 'gitlab', 'linear', 'slack'];
const CATEGORY_CAP = 4;
const ORDER: ServiceCategory[] = ['code', 'tasks', 'chat', 'docs', 'deploy', 'payments', 'other'];
const brokenFirst = (a: ServiceConnection, b: ServiceConnection) => Number(stateOf(a) !== 'failed') - Number(stateOf(b) !== 'failed');
const canOf = (t: Dict, spec: ServiceSpec) => {
  const parts = partsOf(spec.id);
  const actions = parts.reduce((n, part) => n + (part.surface?.actions?.length ?? 0), 0);
  const events = parts.reduce((n, part) => n + (part.surface?.events?.length ?? 0), 0);
  return [actions ? t.steps.canActions(actions) : '', events ? t.steps.canEvents(events) : ''].filter(Boolean).join(' · ') || t.steps.canRequests;
};
const matches = (wanted: string, ...texts: string[]) => !wanted || texts.some((text) => text.toLowerCase().includes(wanted));
type Shown = 'all' | 'connected' | 'free';

function ServiceSections({ connections, wanted, shown, open }: { connections: ServiceConnection[]; wanted: string; shown: Shown; open: (o: Opened) => void }) {
  const t = useT();
  const specOf = (id: string) => services().find((s) => s.id === id);
  const connectedRows: RowSpec[] = [...connections].sort(brokenFirst).flatMap((c) => {
    const spec = specOf(c.service);
    if (!spec || !matches(wanted, c.name, nameOf(t, spec))) return [];
    const failed = stateOf(c) === 'failed';
    return [{ key: c.id, icon: spec.icon, name: c.name, sub: [nameOf(t, spec), c.shared ? t.services.sharedConn : t.services.yourConn, when(t, c.checked)].filter(Boolean).join(' · '), state: { kind: stateOf(c), label: stateText(t, c) }, ...(failed ? { note: wordsOf(t, c.reason).fix } : {}), action: { label: failed ? t.services.fix : t.services.manage, run: () => open({ spec, current: c }) } }];
  });
  const free = services().filter((s) => matches(wanted, nameOf(t, s), canOf(t, s)));
  const rowOf = (spec: ServiceSpec): RowSpec => ({ key: spec.id, icon: spec.icon, name: nameOf(t, spec), sub: spec.id === OWN_SERVICE ? t.services.ownHint : spec.id === OWN_OAUTH ? t.services.ownOauthHint : spec.about ? wordsIn(spec.about, t.lang) : canOf(t, spec), action: { label: t.models.connectShort, run: () => open({ spec }) } });
  const suggested = wanted ? [] : free.filter((s) => SUGGESTED.includes(s.id) && !connections.some((c) => c.service === s.id));
  const rest = free.filter((s) => !suggested.includes(s));
  return (
    <>
      {shown !== 'free' && <ConnSection title={t.services.connectedTitle(connectedRows.length)} rows={connectedRows} empty={wanted ? undefined : t.services.noneHint} />}
      {shown !== 'connected' && <ConnSection title={t.services.suggested} rows={suggested.map(rowOf)} />}
      {shown !== 'connected' && ORDER.map((category) => <ConnSection key={category} title={t.services.categories[category]} rows={rest.filter((s) => (s.category ?? 'other') === category).map(rowOf)} cap={wanted ? undefined : CATEGORY_CAP} />)}
    </>
  );
}

function ToolSections({ servers, wanted, open, notify }: { servers: ToolServer[]; wanted: string; open: (o: Opened) => void; notify: Notify }) {
  const t = useT();
  const presets = TOOL_PRESETS.filter((p) => !servers.some((s) => s.target === p.target) && matches(wanted, p.name));
  const own = servers.filter((s) => matches(wanted, s.name)).map((s): RowSpec => ({ key: s.id, name: s.name, sub: [t.settings.kinds[s.kind], when(t, s.checked)].filter(Boolean).join(' · '), state: { kind: toolState(s), label: t.settings[toolState(s)] }, ...(s.detail && toolState(s) === 'failed' ? { note: s.detail } : {}), action: { label: t.services.manage, run: () => open({ tool: true, id: s.id }) } }));
  const offered = presets.map((p): RowSpec => ({ key: p.id, icon: p.icon, name: p.name, sub: t.settings.presets[p.id] ?? '', action: { label: t.models.connectShort, run: () => open({ tool: true, preset: p }) } }));
  const builtIn: RowSpec[] = [{ key: 'browser', name: t.settings.browserName, sub: t.settings.browserHint, action: { label: t.settings.builtIn, run: () => undefined } }, { key: 'dock', name: t.settings.dockName, sub: t.settings.dockHint, action: { label: t.settings.builtIn, run: () => undefined } }];
  return (
    <>
      <ConnSection title={t.services.connectedTitle(own.length)} rows={own} empty={t.services.noToolsHint} />
      <ConnSection title={t.services.toolsOffered} rows={offered} />
      <RegistrySection wanted={wanted} known={[...servers.map((s) => s.target), ...TOOL_PRESETS.map((p) => p.target)]} notify={notify} />
      <ConnSection title={t.settings.builtIn} rows={builtIn} />
    </>
  );
}

function SpecDialog({ opened, connections, pipelines, onClose, notify }: { opened: Editing; connections: ServiceConnection[]; pipelines: Pipeline[]; onClose: () => void; notify: Notify }) {
  const { spec, current } = opened;
  if (current) return <ConnectionPanel key={current.id} spec={spec} connection={connections.find((c) => c.id === current.id) ?? current} connections={connections} pipelines={pipelines} onClose={onClose} notify={notify} />;
  if (spec.id === 'github' || spec.id === 'gitlab') return <HostDialog key={spec.id} service={spec.id} site="" own={false} onClose={onClose} notify={notify} />;
  return <ServiceDialog key={spec.id} editing={opened} connections={connections} onClose={onClose} notify={notify} />;
}

export function ServicesPanel({ connections, servers, pipelines, notify }: { connections: ServiceConnection[]; servers: ToolServer[]; pipelines: Pipeline[]; notify: Notify }) {
  const t = useT();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [tab, setTab] = useState<'services' | 'tools'>('services');
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState<Shown>('all');
  const wanted = search.trim().toLowerCase();
  const custom = services().find((s) => s.id === OWN_SERVICE);
  return (
    <div className="panel-body conn-page">
      <header className="conn-hero">
        <h1>{t.services.title}</h1>
        <Text color="secondary">{t.services.subtitle}</Text>
      </header>
      <div className="conn-bar">
        <div className="conn-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'services'} className={tab === 'services' ? 'on' : ''} onClick={() => setTab('services')}>{t.services.tabServices}<i>{connections.length}</i></button>
          <button type="button" role="tab" aria-selected={tab === 'tools'} className={tab === 'tools' ? 'on' : ''} onClick={() => setTab('tools')}>{t.services.tabTools}<i>{servers.length}</i></button>
        </div>
        <div className="conn-tools">
          <ConnSearch value={search} onChange={setSearch} label={t.services.search} />
          {tab === 'services' && <div className="conn-shown" role="group" aria-label={t.services.shownLabel}>{(['all', 'connected', 'free'] as const).map((one) => <button key={one} type="button" className={shown === one ? 'on' : ''} aria-pressed={shown === one} onClick={() => setShown(one)}>{t.services.shown[one]}</button>)}</div>}
          {tab === 'services' && custom && <Button label={t.services.addOwn} onClick={() => setOpened({ spec: custom })} />}
          {tab === 'tools' && <Button label={t.services.addTool} onClick={() => setOpened({ tool: true })} />}
        </div>
      </div>
      {tab === 'services'
        ? <ServiceSections connections={connections} wanted={wanted} shown={shown} open={setOpened} />
        : <ToolSections servers={servers} wanted={wanted} open={setOpened} notify={notify} />}
      {opened && 'spec' in opened && <SpecDialog opened={opened} connections={connections} pipelines={pipelines} onClose={() => setOpened(null)} notify={notify} />}
      {opened && 'tool' in opened && <ToolServerDialog key={opened.id ?? opened.preset?.id ?? TOOL} servers={servers} opened={opened.id} preset={opened.preset} onClose={() => setOpened(null)} notify={notify} />}
    </div>
  );
}
