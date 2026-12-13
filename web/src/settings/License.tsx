import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { api } from '../platform/api';
import { ask } from '../platform/confirm';
import { useT } from '../platform/i18n';

const TEAMS = 'feat:teams';
const PEOPLE = 'quota:people';
export interface License { state: 'none' | 'valid' | 'expired' | 'invalid'; plan: string; holder: string; features: (typeof TEAMS)[]; quotas: Partial<Record<typeof PEOPLE, number>>; expires: number | null; given: boolean }
export const teamsOn = (license: License | null) => !!license?.features.includes(TEAMS);

export function useLicense(): [License | null, () => void] {
  const [license, setLicense] = useState<License | null>(null);
  const load = useCallback(() => { api<License>('/license').then(setLicense).catch(() => setLicense(null)); }, []);
  useEffect(load, [load]);
  return [license, load];
}

function Enter({ onDone, notify }: { onDone: () => void; notify: (m: string) => void }) {
  const t = useT();
  const [cert, setCert] = useState('');
  const [busy, setBusy] = useState(false);
  const put = () => { setBusy(true); api('/license', 'POST', { cert }).then(() => { setCert(''); onDone(); }).catch((e: Error) => notify(e.message)).finally(() => setBusy(false)); };
  return (
    <div className="license-enter">
      <TextArea label={t.license.certLabel} description={t.license.certHint} value={cert} onChange={setCert} rows={3} />
      <div><Button variant="primary" label={t.license.activate} isLoading={busy} isDisabled={!cert.trim() || busy} onClick={put} /></div>
    </div>
  );
}

export function LicenseCard({ license, seats, manage, notify, onChanged }: { license: License; seats: number; manage: boolean; notify: (m: string) => void; onChanged: () => void }) {
  const t = useT();
  const words = t.license;
  const until = license.expires ? new Date(license.expires).toLocaleDateString(t.time.locale, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const limit = license.quotas[PEOPLE];
  const remove = async () => { if (await ask(words.removeConfirm, words.remove)) api('/license', 'DELETE').then(onChanged).catch((e: Error) => notify(e.message)); };
  if (license.state === 'valid') {
    return (
      <div className="transfer">
        <div className="row"><Text type="label">{words.title}</Text><Badge variant="green" label={license.plan} /></div>
        <Text type="supporting" color="secondary">{words.valid(license.holder, until)}</Text>
        <Text type="supporting" color="secondary">{limit === undefined ? words.seatsAny(seats) : words.seats(seats, limit)}</Text>
        {manage && !license.given && <div><Button size="sm" variant="ghost" label={words.remove} onClick={() => void remove()} /></div>}
        {license.given && <Text type="supporting" color="secondary">{words.fromEnv}</Text>}
      </div>
    );
  }
  return (
    <div className="transfer license-offer">
      <div className="row"><Text type="label">{words.teamsTitle}</Text><Badge variant="gray" label={license.plan} /></div>
      <Text type="supporting" color="secondary">{words.teamsText}</Text>
      <ul className="license-gives">{words.gives.map((line) => <li key={line}>{line}</li>)}</ul>
      {license.state === 'expired' && <small className="note-warning">{words.expired(license.holder, until)}</small>}
      {license.state === 'invalid' && <small className="note-error">{words.invalid}</small>}
      {manage && !license.given && <Enter onDone={onChanged} notify={notify} />}
      {license.given && <Text type="supporting" color="secondary">{words.fromEnv}</Text>}
    </div>
  );
}
