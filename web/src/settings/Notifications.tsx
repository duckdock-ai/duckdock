import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { TimeInput } from '@astryxdesign/core/TimeInput';
import { createISOTimeString } from '@astryxdesign/core/utils';
import { NOTIFY_CHANNELS, NOTIFY_KINDS, offers, type NotifyChannel, type NotifyKind } from '../../../server/src/people/notify.shared';
import { api, type NotifyShown, type State } from '../platform/api';
import { Deliveries } from './Deliveries';
import { useT } from '../platform/i18n';
import { SettingGroup, SettingRow } from '../platform/SettingRows';
import { showSection } from '../platform/route';

const NO_CONNECTION = '';
const CAN_NOTIFY = typeof Notification !== 'undefined';
const CLOCK_CHARS = 5;
const TIME_WIDTH = 120;
const PICK_WIDTH = 260;
type Patch = Partial<Pick<NotifyShown, 'quiet' | 'chat' | 'digest'>> & { kinds?: Partial<Record<NotifyKind, Partial<Record<NotifyChannel, boolean>>>> };

export function NotificationSettings({ state, notify }: { state: State; notify: (m: string) => void }) {
  const t = useT();
  const [shown, setShown] = useState<NotifyShown | null>(null);
  const load = useCallback(() => api<NotifyShown>('/person/notify').then(setShown).catch((e: Error) => notify(e.message)), [notify]);
  useEffect(() => { void load(); }, [load]);
  const save = (patch: Patch) => api<NotifyShown>('/person/notify', 'PATCH', patch).then(setShown).catch((e: Error) => { notify(e.message); void load(); });
  if (!shown) return null;
  return (
    <section className="notify-settings">
      <Matrix shown={shown} onSave={save} />
      <DesktopPermission />
      <Quiet shown={shown} onSave={save} />
      <Chat key={`${shown.chat.connection}:${shown.chat.channel}`} shown={shown} onSave={save} notify={notify} onTested={load} />
      <Deliveries state={state} notify={notify} />
      <DigestPlan shown={shown} onSave={save} notify={notify} onSent={load} />
      <Text type="supporting" color="secondary">{t.notify.footnote}</Text>
    </section>
  );
}

function Matrix({ shown, onSave }: { shown: NotifyShown; onSave: (p: Patch) => void }) {
  const t = useT();
  const words = t.notify;
  return (
    <SettingGroup title={words.matrixTitle} hint={words.matrixHint}>
      <div className="notify-matrix" role="table" aria-label={words.matrixTitle}>
        <div className="notify-matrix-head" role="row">
          <span role="columnheader" />
          {NOTIFY_CHANNELS.map((c) => <span key={c} role="columnheader"><Text type="supporting" weight="medium" color="secondary">{words.channels[c]}</Text></span>)}
        </div>
        {NOTIFY_KINDS.map((kind) => (
          <div key={kind} className="notify-matrix-row" role="row">
            <span className="notify-matrix-kind" role="rowheader">
              <Text weight="medium">{words.kinds[kind].label}</Text>
              <Text type="supporting" color="secondary">{words.kinds[kind].hint}</Text>
            </span>
            {NOTIFY_CHANNELS.map((c) => (
              <span key={c} role="cell" className="notify-matrix-cell">
                {offers(kind, c) && <Switch size="sm" label={`${words.kinds[kind].label}: ${words.channels[c]}`} isLabelHidden value={shown.kinds[kind][c]} isDisabled={c === 'chat' && !shown.chat.connection} onChange={(on) => onSave({ kinds: { [kind]: { [c]: on } } })} />}
              </span>
            ))}
          </div>
        ))}
      </div>
    </SettingGroup>
  );
}

function DesktopPermission() {
  const t = useT();
  const [permission, setPermission] = useState(CAN_NOTIFY ? Notification.permission : 'denied');
  if (!CAN_NOTIFY || permission === 'granted') return null;
  return (
    <div className="notify-note" role="status">
      <Text color="secondary">{permission === 'denied' ? t.notify.desktopDenied : t.notify.desktopAsk}</Text>
      {permission === 'default' && <Button size="sm" label={t.notify.desktopAllow} onClick={() => void Notification.requestPermission().then(setPermission)} />}
    </div>
  );
}

const clockOf = (value: string | undefined, fallback: string) => (value ? value.slice(0, CLOCK_CHARS) : fallback);

function Quiet({ shown, onSave }: { shown: NotifyShown; onSave: (p: Patch) => void }) {
  const t = useT();
  const words = t.notify;
  const quiet = shown.quiet;
  return (
    <SettingGroup title={words.quietTitle} hint={words.quietHint}>
      <SettingRow label={words.quietOn} hint={quiet.on ? words.quietNow(quiet.from, quiet.to) : words.quietOff}>
        <Switch label={words.quietOn} isLabelHidden value={quiet.on} onChange={(on) => onSave({ quiet: { ...quiet, on } })} />
      </SettingRow>
      <SettingRow label={words.quietWindow}>
        <span className="notify-times">
          <TimeInput label={words.from} isLabelHidden hourFormat="24h" width={TIME_WIDTH} isDisabled={!quiet.on} value={createISOTimeString(quiet.from) ?? undefined} onChange={(v) => onSave({ quiet: { ...quiet, from: clockOf(v, quiet.from) } })} />
          <Text color="secondary">—</Text>
          <TimeInput label={words.to} isLabelHidden hourFormat="24h" width={TIME_WIDTH} isDisabled={!quiet.on} value={createISOTimeString(quiet.to) ?? undefined} onChange={(v) => onSave({ quiet: { ...quiet, to: clockOf(v, quiet.to) } })} />
        </span>
      </SettingRow>
    </SettingGroup>
  );
}

function Chat({ shown, onSave, notify, onTested }: { shown: NotifyShown; onSave: (p: Patch) => Promise<unknown>; notify: (m: string) => void; onTested: () => void }) {
  const t = useT();
  const words = t.notify;
  const [channel, setChannel] = useState(shown.chat.channel);
  const [testing, setTesting] = useState(false);
  const connection = shown.chat_connections.find((c) => c.id === shown.chat.connection || c.name === shown.chat.connection);
  const test = () => { setTesting(true); api('/person/notify/test', 'POST').then(() => notify(words.chatTested)).catch((e: Error) => notify(e.message)).finally(() => { setTesting(false); onTested(); }); };
  if (!shown.chat_connections.length) {
    return (
      <SettingGroup title={words.chatTitle} hint={words.chatHint}>
        <SettingRow label={words.chatConnection} hint={words.chatNoConnections}><Button size="sm" label={words.chatConnect} onClick={() => showSection('services')} /></SettingRow>
      </SettingGroup>
    );
  }
  const options = [{ value: NO_CONNECTION, label: words.chatNone }, ...shown.chat_connections.map((c) => ({ value: c.id, label: c.name, description: c.service }))];
  return (
    <SettingGroup title={words.chatTitle} hint={words.chatHint}>
      <SettingRow label={words.chatConnection}>
        <Selector label={words.chatConnection} isLabelHidden width={PICK_WIDTH} options={options} value={connection?.id ?? NO_CONNECTION} onChange={(v) => void onSave({ chat: { connection: v ?? NO_CONNECTION, channel: v ? channel : '' } })} />
      </SettingRow>
      {connection && (
        <SettingRow label={words.chatChannel} hint={words.chatChannelHint}>
          <span className="notify-chat">
            <TextInput label={words.chatChannel} isLabelHidden width={PICK_WIDTH} value={channel} onChange={setChannel} placeholder={words.chatChannelExample} />
            <Button size="sm" label={words.chatSave} isDisabled={channel.trim() === shown.chat.channel} onClick={() => void onSave({ chat: { connection: connection.id, channel: channel.trim() } })} />
            <Button size="sm" variant="secondary" label={words.chatTest} isDisabled={!shown.chat.channel || testing} onClick={test} />
          </span>
        </SettingRow>
      )}
      {shown.chat_problem && <div className="notify-problem" role="alert"><Text weight="medium">{words.chatProblem}</Text><Text type="supporting">{shown.chat_problem}</Text></div>}
    </SettingGroup>
  );
}

function DigestPlan({ shown, onSave, notify, onSent }: { shown: NotifyShown; onSave: (p: Patch) => void; notify: (m: string) => void; onSent: () => void }) {
  const t = useT();
  const words = t.notify;
  const digest = shown.digest;
  const [sending, setSending] = useState(false);
  const send = () => { setSending(true); api('/digest/send', 'POST').then(() => { notify(words.digestSentNow); onSent(); }).catch((e: Error) => notify(e.message)).finally(() => setSending(false)); };
  const sent = shown.digest_sent ? words.digestSent(new Date(shown.digest_sent).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) : words.digestNever;
  return (
    <SettingGroup title={words.digestTitle} hint={words.digestHint}>
      <SettingRow label={words.digestOn} hint={sent}>
        <Switch label={words.digestOn} isLabelHidden value={digest.on} onChange={(on) => onSave({ digest: { ...digest, on } })} />
      </SettingRow>
      <SettingRow label={words.digestAt} hint={words.digestAtHint}>
        <TimeInput label={words.digestAt} isLabelHidden hourFormat="24h" width={TIME_WIDTH} isDisabled={!digest.on} value={createISOTimeString(digest.at) ?? undefined} onChange={(v) => onSave({ digest: { ...digest, at: clockOf(v, digest.at) } })} />
      </SettingRow>
      <SettingRow label={words.digestLead} hint={words.digestLeadHint}>
        <Switch label={words.digestLead} isLabelHidden value={digest.lead} onChange={(lead) => onSave({ digest: { ...digest, lead } })} />
      </SettingRow>
      <SettingRow label={words.digestNow} hint={words.digestNowHint}>
        <Button size="sm" variant="secondary" label={words.digestSendNow} isDisabled={sending} onClick={send} />
      </SettingRow>
    </SettingGroup>
  );
}
