import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, type ApiToken } from '../platform/api';
import { ask } from '../platform/confirm';
import { useT, type Dict } from '../platform/i18n';
import { SettingGroup } from '../platform/SettingRows';

const PATH = '/me/api-tokens';
const day = (t: Dict, at: number) => new Date(at).toLocaleDateString(t.time.locale, { day: 'numeric', month: 'short', year: 'numeric' });

export function ApiTokens({ notify }: { notify: (m: string) => void }) {
  const t = useT();
  const [list, setList] = useState<ApiToken[] | null>(null);
  const [name, setName] = useState('');
  const [made, setMade] = useState<string | null>(null);
  const fail = (e: Error) => notify(e.message);
  const reload = useCallback(() => { api<ApiToken[]>(PATH).then(setList).catch(() => setList([])); }, []);
  useEffect(reload, [reload]);
  const create = () => api<ApiToken & { token: string }>(PATH, 'POST', { name: name.trim() }).then((r) => { setMade(r.token); setName(''); reload(); }).catch(fail);
  const revoke = async (one: ApiToken) => { if (await ask(t.apiTokens.revokeConfirm(one.name), t.apiTokens.revoke)) api(`${PATH}/${one.id}`, 'DELETE').then(reload).catch(fail); };
  const copy = () => { if (made) navigator.clipboard?.writeText(made).then(() => notify(t.apiTokens.copied)).catch(fail); };
  return (
    <SettingGroup title={t.apiTokens.title} hint={t.apiTokens.hint} mark="api_tokens">
      {list?.map((one) => (
        <div key={one.id} className="pref-row">
          <div className="pref-row-text">
            <Text weight="medium" maxLines={1}>{one.name}</Text>
            <Text type="supporting" color="secondary" hasTabularNumbers>{`ddk_…${one.hint} · ${t.apiTokens.made(day(t, one.created))} · ${one.last_used ? t.apiTokens.used(day(t, one.last_used)) : t.apiTokens.unused}`}</Text>
          </div>
          <div className="pref-row-control token-actions"><Button size="sm" variant="ghost" label={t.apiTokens.revoke} onClick={() => { void revoke(one); }} /></div>
        </div>
      ))}
      {list && !list.length && !made && <div className="pref-row"><Text type="supporting" color="secondary">{t.apiTokens.none}</Text></div>}
      {made
        ? (
          <div className="pref-row wide token-made">
            <div className="pref-row-text"><Text weight="medium">{t.apiTokens.once}</Text></div>
            <pre className="account-command">{made}</pre>
            <div className="row"><Button size="sm" variant="primary" label={t.apiTokens.copy} onClick={copy} /><Button size="sm" variant="ghost" label={t.apiTokens.done} onClick={() => setMade(null)} /></div>
          </div>
        )
        : (
          <form className="pref-row token-new" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void create(); }}>
            <TextInput label={t.apiTokens.name} isLabelHidden value={name} onChange={setName} placeholder={t.apiTokens.namePlaceholder} />
            <div className="pref-row-control"><Button type="submit" size="sm" variant="secondary" label={t.apiTokens.create} isDisabled={!name.trim()} /></div>
          </form>
        )}
    </SettingGroup>
  );
}
