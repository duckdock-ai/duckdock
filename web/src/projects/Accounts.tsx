import { useCallback, useEffect, useState } from 'react';
import { ask } from '../platform/confirm';
import { Button } from '@astryxdesign/core/Button';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';

export type Provider = 'claude' | 'github' | 'codex';
interface Login { running: boolean; ok: boolean; url: string; code: string; lines: string[] }
export interface Account { provider: Provider; installed: boolean; signedIn: boolean; detail: string; expires: number | null; login: Login | null }
const SOON_MS = 259_200_000;
const INSTALL: Record<Provider, string> = { claude: 'npm i -g @anthropic-ai/claude-code', github: 'brew install gh', codex: 'npm i -g @openai/codex' };

export function useSignIns<T>(path: string): [T[] | null, () => void] {
  const [list, setList] = useState<T[] | null>(null);
  const load = useCallback(() => { api<T[]>(path).then(setList).catch(() => setList([])); }, [path]);
  useEffect(() => {
    load();
    window.addEventListener('duckdock-auth', load);
    return () => window.removeEventListener('duckdock-auth', load);
  }, [load]);
  return [list, load];
}
export const useAccounts = () => useSignIns<Account>('/auth');

export function AccountsPanel({ notify }: { notify: (m: string) => void }) {
  const t = useT();
  const [list, reload] = useAccounts();
  return (
    <div className="panel-body">
      <Text type="supporting" color="secondary">{t.accounts.subtitle}</Text>
      {!list && <Text color="secondary">{t.common.loading}</Text>}
      {list?.map((a) => <AccountCard key={a.provider} account={a} onChange={reload} notify={notify} />)}
      <ExternalAccess notify={notify} />
    </div>
  );
}

interface Access { url: string; key: string; command: string; issued: boolean; own?: boolean }
function ExternalAccess({ notify }: { notify: (m: string) => void }) {
  const t = useT();
  const [access, setAccess] = useState<Access | null>(null);
  useEffect(() => { api<Access>('/operator-access').then(setAccess).catch((e) => notify(e.message)); }, [notify]);
  if (!access) return null;
  if (access.own) return <section className="account"><Text weight="semibold">{t.accounts.externalTitle}</Text><Text type="supporting" color="secondary">{t.accounts.externalOwn}</Text></section>;
  const copy = () => void navigator.clipboard?.writeText(access.command).then(() => notify(t.accounts.externalCopied)).catch(() => undefined);
  const issue = async () => { if (!access.issued || await ask(t.accounts.externalRotateConfirm, t.accounts.externalRotate)) api<Access>('/operator-access/rotate', 'POST').then(setAccess).catch((e) => notify(e.message)); };
  return (
    <section className="account">
      <div className="row">
        <div className="grow">
          <Text weight="semibold">{t.accounts.externalTitle}</Text>
          <Text type="supporting" color="secondary">{t.accounts.externalAbout}</Text>
        </div>
      </div>
      <Text type="supporting" color="secondary">{access.key ? t.accounts.externalOnce : access.issued ? t.accounts.externalIssued : t.accounts.externalNone}</Text>
      {access.key && <pre className="account-command">{access.command}</pre>}
      <div className="row end wrap">
        <Button variant={access.key ? 'ghost' : 'secondary'} size="sm" label={access.issued ? t.accounts.externalRotate : t.accounts.externalIssue} onClick={() => void issue()} />
        {access.key && <Button size="sm" label={t.accounts.externalCopy} onClick={copy} />}
      </div>
    </section>
  );
}

const expiresSoon = (account: Account, now: number) => account.signedIn && !!account.expires && account.expires - now < SOON_MS;
function stateLine(t: Dict, account: Account): string {
  if (!account.installed) return t.accounts.notInstalled;
  return account.signedIn ? account.detail || t.accounts.signedIn : t.accounts.signedOut;
}
const dayOf = (t: Dict, at: number | null) => (at ? new Date(at).toLocaleDateString(t.time.locale, { day: 'numeric', month: 'long' }) : '');

export function AccountCard({ account, at, onChange, notify }: { account: Account; at?: string; onChange: () => void; notify: (m: string) => void }) {
  const t = useT();
  const [pasted, setPasted] = useState('');
  const { provider, login } = account;
  const path = `/auth/${provider}`;
  const call = (suffix: string, method: 'POST' | 'DELETE', body?: unknown) => api(`${path}${suffix}${at ? `?connection=${at}` : ''}`, method, body).then(onChange).catch((e) => notify(e.message));
  const openPage = () => {
    if (login?.code) void navigator.clipboard?.writeText(login.code).catch(() => undefined);
    window.open(login?.url, '_blank', 'noopener');
  };
  const [now] = useState(() => Date.now());
  const expiring = expiresSoon(account, now);
  const state = stateLine(t, account);
  return (
    <section className="account" aria-label={t.accounts.names[provider]}>
      <div className="row">
        <StatusDot variant={account.signedIn ? (expiring ? 'warning' : 'success') : account.installed ? 'warning' : 'neutral'} label={state} />
        <div className="grow">
          <Text weight="semibold">{t.accounts.names[provider]}</Text>
          <Text type="supporting" color="secondary">{t.accounts.uses[provider]}</Text>
        </div>
        <Text type="supporting" color="secondary">{state}</Text>
        {account.installed && !login?.running && (
          <Button size="sm" variant={account.signedIn ? 'secondary' : 'primary'} label={account.signedIn ? t.accounts.again : t.accounts.signIn} onClick={() => void call('/login', 'POST')} />
        )}
        {login?.running && <Button size="sm" variant="ghost" label={t.common.cancel} onClick={() => void call('/login', 'DELETE')} />}
      </div>
      {expiring && <Text type="supporting">{t.accounts.expires(dayOf(t, account.expires))}</Text>}
      {!account.installed && <Text type="supporting" color="secondary">{t.accounts.install} <code>{INSTALL[provider]}</code></Text>}
      {login?.running && <LoginSteps login={login} pasted={pasted} onPasted={setPasted} onOpen={openPage} onSend={() => { void call('/input', 'POST', { text: pasted }); setPasted(''); }} />}
      {login && !login.running && !login.ok && <LoginFailure login={login} />}
    </section>
  );
}


function LoginSteps({ login, pasted, onPasted, onOpen, onSend }: { login: Login; pasted: string; onPasted: (text: string) => void; onOpen: () => void; onSend: () => void }) {
  const t = useT();
  return (
    <div className="account-login">
      <Text>{login.code ? t.accounts.stepCode : t.accounts.stepBrowser}</Text>
      {login.code && <code className="device-code">{login.code}</code>}
      <div className="row">
        {login.url
          ? <Button size="sm" variant="primary" label={login.code ? t.accounts.openAndCopy : t.accounts.openPage} onClick={onOpen} />
          : <Text type="supporting" color="secondary">{t.accounts.waiting}</Text>}
      </div>
      {!login.code && (
        <div className="row">
          <div className="grow"><TextInput label={t.accounts.paste} description={t.accounts.pasteDescription} value={pasted} onChange={onPasted} /></div>
          <Button size="sm" label={t.accounts.send} isDisabled={!pasted.trim()} onClick={onSend} />
        </div>
      )}
    </div>
  );
}

function LoginFailure({ login }: { login: Login }) {
  const t = useT();
  return (
    <div className="account-login">
      <Text color="secondary">{t.accounts.failed}</Text>
      {login.lines.length > 0 && <pre className="account-log">{login.lines.join('\n')}</pre>}
    </div>
  );
}
