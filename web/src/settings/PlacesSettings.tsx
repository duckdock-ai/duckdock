import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, command, LOCAL_PLACE, type PlaceShown } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { SettingGroup, SettingRow } from '../platform/SettingRows';
import { ask } from '../platform/confirm';
import { useConfigValues } from './useConfigValues';

const MODEL_PROXY_LOCAL = 'model_proxy_local';
const SANDBOX_SOCKETS = 'sandbox_sockets';
const SOCKET_ROWS = 3;
const DOCKER = 'docker';
const NETWORKS = ['proxy', 'open'] as const;
type Network = (typeof NETWORKS)[number];
const MAX_CPUS = 64;
const STATE_DOT = { ok: 'success', unreachable: 'error', unknown: 'warning' } as const;

interface Draft { name: string; image: string; network: Network; cpus: number | null; memory_mb: number | null }
const EMPTY: Draft = { name: '', image: '', network: 'proxy', cpus: null, memory_mb: null };

export const stateWord = (t: Dict, place: PlaceShown): string => (place.state === 'ok' ? t.places.working : place.state === 'unreachable' ? t.places.down : t.places.unchecked);
export const stateLine = (t: Dict, place: PlaceShown): string => (place.state === 'ok' ? t.places.working : place.state === 'unreachable' ? t.places.unreachable(place.detail ?? '') : t.places.unchecked);

function PlaceRow({ place, notify }: { place: PlaceShown; notify: (m: string) => void }) {
  const t = useT();
  const [checking, setChecking] = useState(false);
  const check = () => { setChecking(true); command('place.check', { id: place.id }).catch((e: Error) => notify(e.message)).finally(() => setChecking(false)); };
  const remove = async () => { if (await ask(t.places.removeConfirm(place.name), t.places.remove)) command('place.remove', { id: place.id }).then(() => notify(t.places.removed)).catch((e: Error) => notify(e.message)); };
  const image = typeof place.settings.image === 'string' ? place.settings.image : '';
  return (
    <SettingRow label={place.name} hint={[t.places.kind(place.kind), image, place.state === 'unreachable' ? place.detail : null].filter(Boolean).join(' · ')}>
      <span className="place-row-actions">
        <span className="place-row-state" title={stateLine(t, place)}>
          <StatusDot variant={STATE_DOT[place.state]} label={stateLine(t, place)} />
          <Text type="supporting" color="secondary" maxLines={1}>{checking ? t.places.checking : stateWord(t, place)}</Text>
        </span>
        <Button size="sm" variant="secondary" label={t.places.check} isDisabled={checking} onClick={check} />
        <Button size="sm" variant="secondary" label={t.places.remove} onClick={() => void remove()} />
      </span>
    </SettingRow>
  );
}

function NewPlace({ onDone, notify }: { onDone: () => void; notify: (m: string) => void }) {
  const t = useT();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const set = (change: Partial<Draft>) => setDraft((d) => ({ ...d, ...change }));
  const save = () => {
    const settings = { image: draft.image.trim(), network: draft.network, ...(draft.cpus ? { cpus: draft.cpus } : {}), ...(draft.memory_mb ? { memory_mb: draft.memory_mb } : {}) };
    command('place.save', { name: draft.name.trim(), kind: DOCKER, settings }).then(() => { notify(t.places.saved); onDone(); }).catch((e: Error) => notify(e.message));
  };
  return (
    <div className="set-free set-stack place-new">
      <Text weight="semibold">{t.places.newTitle}</Text>
      <TextInput label={t.places.name} value={draft.name} placeholder={t.places.namePlaceholder} onChange={(v) => set({ name: v })} />
      <TextInput label={t.places.image} description={t.places.imageHint} value={draft.image} placeholder="node:22" onChange={(v) => set({ image: v })} />
      <Selector label={t.places.network} value={draft.network} options={[{ value: 'proxy', label: t.places.networkProxy }, { value: 'open', label: t.places.networkOpen }]} onChange={(v) => set({ network: NETWORKS.find((one) => one === v) ?? 'proxy' })} />
      <span className="place-new-limits">
        <NumberInput label={t.places.cpus} value={draft.cpus} min={1} max={MAX_CPUS} hasClear onChange={(v) => set({ cpus: v })} />
        <NumberInput label={t.places.memory} value={draft.memory_mb} min={1} isIntegerOnly hasClear onChange={(v) => set({ memory_mb: v })} />
      </span>
      <Text type="supporting" color="secondary">{t.places.lifetime}</Text>
      <span className="row">
        <Button size="sm" label={t.common.save} isDisabled={!draft.name.trim() || !draft.image.trim()} onClick={save} />
        <Button size="sm" variant="secondary" label={t.common.cancel} onClick={onDone} />
      </span>
    </div>
  );
}

function SocketsRow({ kept, onSaved, notify }: { kept: string; onSaved: (value: string) => void; notify: (m: string) => void }) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? kept;
  const save = () => api(`/config/${SANDBOX_SOCKETS}`, 'PUT', { value: shown }).then(() => { onSaved(shown); setDraft(null); notify(t.places.socketsSaved); }).catch((e: Error) => notify(e.message));
  return (
    <SettingRow mark={SANDBOX_SOCKETS} label={t.places.sockets} hint={t.places.socketsHint} wide>
      <div className="set-stack">
        <TextArea label={t.places.sockets} isLabelHidden rows={SOCKET_ROWS} value={shown} placeholder="/var/run/docker.sock" onChange={setDraft} />
        {draft !== null && draft !== kept && <span className="row"><Button size="sm" label={t.common.save} onClick={save} /><Button size="sm" variant="secondary" label={t.common.cancel} onClick={() => setDraft(null)} /></span>}
      </div>
    </SettingRow>
  );
}

export function PlacesSettings({ places, notify }: { places: PlaceShown[]; notify: (m: string) => void }) {
  const t = useT();
  const [adding, setAdding] = useState(false);
  const [values, setValues] = useConfigValues(notify);
  const proxied = values[MODEL_PROXY_LOCAL] === 'on';
  const setProxied = (on: boolean) => {
    const value = on ? 'on' : 'off';
    setValues((all) => ({ ...all, [MODEL_PROXY_LOCAL]: value }));
    api(`/config/${MODEL_PROXY_LOCAL}`, 'PUT', { value }).catch((e: Error) => notify(e.message));
  };
  return (
    <SettingGroup mark="places" title={t.places.title} hint={t.places.hint}>
      {places.filter((one) => one.id !== LOCAL_PLACE).map((place) => <PlaceRow key={place.id} place={place} notify={notify} />)}
      <SettingRow mark={MODEL_PROXY_LOCAL} label={t.places.modelProxyHere} hint={t.places.modelProxyHereHint}>
        <Switch label={t.places.modelProxyHere} isLabelHidden value={proxied} onChange={setProxied} />
      </SettingRow>
      <SocketsRow kept={values[SANDBOX_SOCKETS] ?? ''} onSaved={(value) => setValues((all) => ({ ...all, [SANDBOX_SOCKETS]: value }))} notify={notify} />
      {adding ? <NewPlace onDone={() => setAdding(false)} notify={notify} /> : <div className="set-free"><Button size="sm" variant="secondary" label={t.places.add} onClick={() => setAdding(true)} /></div>}
    </SettingGroup>
  );
}
