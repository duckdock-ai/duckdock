import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, serviceSpec } from '../platform/api';
import { NavIcon } from '../platform/icons';
import { useT } from '../platform/i18n';
import { ConnectFrame } from './Catalog';
import { HostAccess, type HostService } from './HostAccess';
import { wordsOf } from './Services';

export type { HostService } from './HostAccess';
type Notify = (m: string) => void;
type T = ReturnType<typeof useT>;
interface Options { site: string; own_site: boolean; app: { ready: boolean; reason: string }; install_page: string; may_share: boolean; cli: { tool: string; login: string } | null; token_page: string }
type Whose = 'me' | 'shared';
interface Device { flow: string; user_code: string; verification_uri: string; verification_uri_complete: string; interval: number }
type Phase = { at: 'idle' } | { at: 'installing' } | { at: 'device'; device: Device | null } | { at: 'done'; id: string; who: string } | { at: 'failed'; text: string };
interface Checked { id: string; ok: boolean; detail: string; reason: string; account?: string }

const SECOND_MS = 1000;
const SITE_DELAY_MS = 400;
const open = (url: string) => window.open(url, '_blank', 'noopener');

function useOptions(service: HostService, site: string) {
  const [options, setOptions] = useState<Options | null>(null);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      api<Options>(`/hosts/${service}/options${site ? `?site=${encodeURIComponent(site)}` : ''}`).then((o) => { if (alive) setOptions(o); }).catch(() => { if (alive) setOptions(null); });
    }, SITE_DELAY_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [service, site]);
  return options;
}

function useDevicePoll(device: Device | null, onDone: (id: string, who?: string) => void, onFailed: (text: string) => void) {
  useEffect(() => {
    if (!device) return undefined;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const ask = (interval: number) => {
      timer = setTimeout(() => {
        api<{ state: 'pending'; interval: number } | ({ state: 'done' } & Checked)>(`/hosts/device/${device.flow}/poll`, 'POST')
          .then((r) => { if (!alive) return; if (r.state === 'pending') ask(r.interval); else if (r.ok) onDone(r.id, r.account); else onFailed(r.detail); })
          .catch((e: Error) => { if (alive) onFailed(e.message); });
      }, interval * SECOND_MS);
    };
    ask(device.interval);
    return () => { alive = false; clearTimeout(timer); };
  }, [device, onDone, onFailed]);
}

function DeviceCode({ name, device, onCancel }: { name: string; device: Device | null; onCancel: () => void }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  if (!device) return <p className="signin-status" role="status"><span className="signin-spin" aria-hidden="true" />{t.signin.starting}</p>;
  const copy = () => { void navigator.clipboard.writeText(device.user_code).then(() => setCopied(true)); };
  return (
    <div className="signin-device">
      <Text weight="semibold">{t.signin.confirmTitle(name)}</Text>
      <Text type="supporting" color="secondary">{t.signin.codeLine(device.verification_uri)}</Text>
      <button type="button" className="signin-code" onClick={copy} aria-label={t.signin.copy}>{[...device.user_code].map((ch, i) => <span key={i} className={ch === '-' ? 'gap' : ''}>{ch}</span>)}</button>
      <div className="signin-actions">
        <Button variant="ghost" label={t.signin.cancel} onClick={onCancel} />
        <Button label={copied ? t.signin.copied : t.signin.copy} onClick={copy} />
        <Button variant="primary" label={t.signin.openHost(name)} onClick={() => open(device.verification_uri_complete || device.verification_uri)} />
      </div>
      <p className="signin-status" role="status"><span className="signin-spin" aria-hidden="true" />{t.signin.polling(device.interval)}</p>
    </div>
  );
}

function OwnerChoice({ whose, mayShare, loaded, onChange }: { whose: Whose; mayShare: boolean; loaded: boolean; onChange: (whose: Whose) => void }) {
  const t = useT();
  if (!loaded) return null;
  const line = whose === 'me' ? t.signin.forMeLine : t.signin.forEveryoneLine;
  return (
    <div className="signin-owner">
      <Text weight="medium">{t.signin.whose}</Text>
      <SegmentedControl label={t.signin.whose} size="sm" layout="fill" value={whose} onChange={(v) => onChange(v === 'shared' ? 'shared' : 'me')}>
        <SegmentedControlItem value="me" label={t.signin.forMe} />
        <SegmentedControlItem value="shared" label={t.signin.forEveryone} isDisabled={!mayShare} />
      </SegmentedControl>
      <Text type="supporting" color="secondary">{mayShare ? line : `${line} ${t.signin.onlyManagersShare}`}</Text>
    </div>
  );
}

function useWhose(options: Options | null) {
  const [chosen, setChosen] = useState<Whose | null>(null);
  const mayShare = !!options?.may_share;
  const whose: Whose = mayShare ? chosen ?? 'shared' : 'me';
  return { whose, mayShare, setChosen };
}

function TokenWay({ service, name, options, whose, notify, onDone }: { service: HostService; name: string; options: Options; whose: Whose; notify: Notify; onDone: (id: string, who?: string) => void }) {
  const t = useT();
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const connect = () => {
    setBusy(true); setFailed('');
    api<Checked>('/services', 'POST', { service, name, for: whose, values: { token: token.trim(), ...(service === 'gitlab' ? { site: options.site } : {}) } })
      .then((r) => { if (r.ok) onDone(r.id, r.account); else { setFailed(`${wordsOf(t, r.reason).label}. ${wordsOf(t, r.reason).fix}`); void api(`/services/${r.id}`, 'DELETE'); } })
      .catch((e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  return (
    <div className="signin-way">
      <Text weight="semibold">{t.signin.token}</Text>
      <Text type="supporting" color="secondary">{service === 'github' ? t.signin.tokenLineGithub : t.signin.tokenLineGitlab}</Text>
      <a className="signin-link" href={options.token_page} target="_blank" rel="noreferrer"><NavIcon name="link" />{t.signin.createToken(options.own_site ? options.site : name)}</a>
      <TextInput label={t.signin.tokenLabel} type="password" value={token} onChange={setToken} width="100%" />
      {failed && <Text className="form-error" wordBreak="break-word">{failed}</Text>}
      <div className="signin-actions"><Button label={busy ? t.signin.checking : t.signin.connectToken} isLoading={busy} isDisabled={!token.trim() || busy} onClick={connect} /></div>
    </div>
  );
}

interface Way { service: HostService; own: boolean; given: string; site: string; appId: string; reconnect: string | undefined; whose: Whose }

function useSignIn(way: Way, installPage: string) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>({ at: 'idle' });
  const [cliBusy, setCliBusy] = useState(false);
  const [onDone] = useState(() => (id: string, who = '') => setPhase({ at: 'done', id, who }));
  const [onFailed] = useState(() => (text: string) => setPhase({ at: 'failed', text }));
  useDevicePoll(phase.at === 'device' ? phase.device : null, onDone, onFailed);
  const startDevice = () => {
    setPhase({ at: 'device', device: null });
    const body = { ...(way.own ? { site: way.site.trim(), client_id: way.appId.trim() } : {}), ...(way.reconnect ? { connection: way.reconnect } : { for: way.whose }) };
    api<Device>(`/hosts/${way.service}/device`, 'POST', body).then((device) => setPhase({ at: 'device', device })).catch((e: Error) => onFailed(e.message));
  };
  const install = () => { open(installPage); setPhase({ at: 'installing' }); };
  const cancelDevice = () => { if (phase.at === 'device' && phase.device) void api(`/hosts/device/${phase.device.flow}`, 'DELETE'); setPhase({ at: 'idle' }); };
  const useCli = () => {
    setCliBusy(true);
    const site = way.own ? way.site.trim() : way.given;
    api<Checked>(`/hosts/${way.service}/cli`, 'POST', { for: way.whose, ...(site ? { site } : {}) })
      .then((r) => (r.ok ? onDone(r.id, r.account) : onFailed(`${wordsOf(t, r.reason).label}: ${r.detail}`)))
      .catch((e: Error) => onFailed(e.message)).finally(() => setCliBusy(false));
  };
  return { phase, setPhase, cliBusy, onDone, install, startDevice, cancelDevice, useCli };
}

function DoneView({ service, id, who, name, onClose }: { service: HostService; id: string; who: string; name: string; onClose: () => void }) {
  const t = useT();
  return (
    <>
      <div className="signin-done" role="status">
        <span className="signin-ok" aria-hidden="true"><NavIcon name="check" /></span>
        <Text weight="semibold">{t.signin.done(who || name)}</Text>
      </div>
      <HostAccess service={service} connection={id} />
      <div className="signin-actions"><Button variant="primary" label={t.signin.finish} onClick={onClose} /></div>
    </>
  );
}

function InstallSteps({ name, installPage, onContinue, onCancel }: { name: string; installPage: string; onContinue: () => void; onCancel: () => void }) {
  const t = useT();
  return (
    <div className="signin-main">
      <ol className="signin-steps">
        <li><span className="signin-step-no" aria-hidden="true">1</span><span className="signin-step-text"><Text weight="semibold">{t.signin.stepInstall(name)}</Text><Text type="supporting" color="secondary">{t.signin.stepInstallLine}</Text><button type="button" className="signin-link link" onClick={() => open(installPage)}><NavIcon name="link" />{t.signin.openAgain(name)}</button></span></li>
        <li><span className="signin-step-no" aria-hidden="true">2</span><span className="signin-step-text"><Text weight="semibold">{t.signin.stepConfirm}</Text><Text type="supporting" color="secondary">{t.signin.stepConfirmLine(name)}</Text></span></li>
      </ol>
      <div className="signin-actions"><Button variant="ghost" label={t.signin.cancel} onClick={onCancel} /><Button variant="primary" label={t.signin.installed} onClick={onContinue} /></div>
    </div>
  );
}

interface MainProps { service: HostService; name: string; ready: boolean; why: string; reconnect: boolean; installPage: string; onInstall: () => void; onDevice: () => void }

function MainWay({ service, name, ready, why, reconnect, installPage, onInstall, onDevice }: MainProps) {
  const t = useT();
  const github = service === 'github' && !reconnect;
  return (
    <div className="signin-main">
      <Button variant="primary" size="lg" width="100%" label={reconnect ? t.signin.reconnect(name) : github ? t.signin.grant : t.signin.connectHost(name)} isDisabled={!ready || (github && !installPage)} onClick={github ? onInstall : onDevice} />
      <Text type="supporting" color="secondary">{!ready ? why : github ? t.signin.grantLine : service === 'gitlab' ? t.access.gitlabNote : t.signin.reconnectLine(name)}</Text>
      {github && ready && <button type="button" className="signin-link link" onClick={onDevice}>{t.signin.alreadyInstalled}</button>}
    </div>
  );
}

function CliRow({ cli, busy, onUse }: { cli: Options['cli']; busy: boolean; onUse: () => void }) {
  const t = useT();
  if (!cli) return null;
  return (
    <div className="signin-row">
      <span className="signin-row-text"><Text weight="medium">{t.signin.cli(cli.tool, cli.login)}</Text><Text type="supporting" color="secondary">{t.signin.cliLine}</Text></span>
      <Button label={busy ? t.signin.usingCli : t.signin.useCli} isLoading={busy} isDisabled={busy} onClick={onUse} />
    </div>
  );
}

function readiness(way: Way, options: Options | null, t: T) {
  if (way.own) {
    const why = !way.site.trim() ? t.signin.needSite : !way.appId.trim() ? t.signin.needApp : '';
    return { ready: !why, why };
  }
  return { ready: !!options?.app.ready, why: options ? options.app.reason : t.hosts.looking };
}

function OwnSite({ site, appId, onSite, onAppId }: { site: string; appId: string; onSite: (v: string) => void; onAppId: (v: string) => void }) {
  const t = useT();
  return (
    <>
      <TextInput label={t.signin.site} value={site} onChange={onSite} placeholder="https://gitlab.example.com" />
      <TextInput label={t.signin.appId} description={t.signin.appIdHint} value={appId} onChange={onAppId} />
    </>
  );
}

function Failure({ phase, onRetry }: { phase: Phase; onRetry: () => void }) {
  const t = useT();
  if (phase.at !== 'failed') return null;
  return <div className="signin-failed" role="alert"><Text wordBreak="break-word">{phase.text}</Text><Button size="sm" variant="ghost" label={t.signin.retry} onClick={onRetry} /></div>;
}

interface OtherProps { service: HostService; name: string; options: Options | null; whose: Whose; cliBusy: boolean; onCli: () => void; notify: Notify; onDone: (id: string, who?: string) => void }

function OtherWays({ service, name, options, whose, cliBusy, onCli, notify, onDone }: OtherProps) {
  const t = useT();
  return (
    <>
      <CliRow cli={options?.cli ?? null} busy={cliBusy} onUse={onCli} />
      {options && (
        <details className="signin-more">
          <summary>{t.signin.other}</summary>
          <TokenWay service={service} name={name} options={options} whose={whose} notify={notify} onDone={onDone} />
        </details>
      )}
    </>
  );
}

interface Props { service: HostService; site?: string; own?: boolean; reconnect?: string; onClose: () => void; notify: Notify }

export function HostSignIn({ service, site: given = '', own = false, reconnect, onClose, notify }: Props) {
  const t = useT();
  const name = serviceSpec(service)?.name ?? service;
  const [site, setSite] = useState(given);
  const [appId, setAppId] = useState('');
  const options = useOptions(service, own ? site : given);
  const { whose, mayShare, setChosen } = useWhose(options);
  const way: Way = { service, own, given, site, appId, reconnect, whose };
  const installPage = options?.install_page ?? '';
  const flow = useSignIn(way, installPage);
  const { ready, why } = readiness(way, options, t);
  const { phase } = flow;
  const hint = service === 'github' ? t.signin.hintGithub : t.signin.hintGitlab;
  if (phase.at === 'done') return <ConnectFrame name={name} hint={hint} onClose={onClose}><DoneView service={service} id={phase.id} who={phase.who} name={name} onClose={onClose} /></ConnectFrame>;
  const idle = phase.at === 'idle' || phase.at === 'failed';
  return (
    <ConnectFrame name={name} hint={hint} onClose={onClose}>
      {own && idle && <OwnSite site={site} appId={appId} onSite={setSite} onAppId={setAppId} />}
      {idle && !reconnect && <OwnerChoice whose={whose} mayShare={mayShare} loaded={!!options} onChange={setChosen} />}
      <Failure phase={phase} onRetry={() => flow.setPhase({ at: 'idle' })} />
      {idle && <MainWay service={service} name={name} ready={ready} why={why} reconnect={!!reconnect} installPage={installPage} onInstall={flow.install} onDevice={flow.startDevice} />}
      {phase.at === 'installing' && <InstallSteps name={name} installPage={installPage} onContinue={flow.startDevice} onCancel={() => flow.setPhase({ at: 'idle' })} />}
      {phase.at === 'device' && <DeviceCode name={name} device={phase.device} onCancel={flow.cancelDevice} />}
      {idle && !reconnect && <OtherWays service={service} name={name} options={options} whose={whose} cliBusy={flow.cliBusy} onCli={flow.useCli} notify={notify} onDone={flow.onDone} />}
    </ConnectFrame>
  );
}
