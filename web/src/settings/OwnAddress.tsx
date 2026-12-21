import { useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import type { Found, ServerKind } from '../../../server/src/agents/serverKinds.shared';
import { CUSTOM_PROVIDER, OPENAI_COMPATIBLE } from '../../../server/src/agents/providers.shared';
import { api, type Connection } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { ServiceIcon } from '../platform/ServiceIcon';
import { runLocal } from './localHooks';
import { isFailure, useOffered, type Done, type Offered } from './Models';
import { ModelPropertiesBlock } from './ModelProperties';

type Notify = (m: string) => void;
type Missing = Extract<Found, { found: false }>['reason'];
const PROVIDER_OF: Record<ServerKind, string> = { ollama: 'ollama', lmstudio: 'lmstudio', llamacpp: OPENAI_COMPATIBLE, openai: OPENAI_COMPATIBLE, anthropic: CUSTOM_PROVIDER };
const DIALOG_WIDTH = 600;

const hostOf = (address: string) => URL.parse(address)?.host ?? address;
const nameFor = (t: Dict, found: Extract<Found, { found: true }>, address: string) => t.models.own.names[found.kind] || hostOf(address);
export const findAt = (base_url: string, secret = '') => runLocal<Found>('endpoint.find', { base_url, secret });

const checkAt = (id: string): Promise<Done> => api<{ ok: boolean; detail: string; reason: string }>(`/connections/${id}/check`, 'POST').then((checked) => ({ phase: 'done', id, ...checked }));

async function connectFound(found: Extract<Found, { found: true }>, models: string[], name: string, secret: string): Promise<Done> {
  const made = await api<{ id: string }>('/connections', 'POST', { name, auth: 'endpoint', secret, base_url: found.base_url, models: models.join(', '), runtime: found.runtime, provider: PROVIDER_OF[found.kind] });
  return checkAt(made.id);
}

function FoundLine({ found, missing }: { found: Found | null; missing: Missing | null }) {
  const t = useT();
  const words = t.models.own;
  if (missing) return <div className="model-result failed" role="alert"><Text weight="semibold">{words.missing[missing].label}</Text><Text type="supporting">{words.missing[missing].fix}</Text></div>;
  if (!found?.found) return null;
  return <div className="model-result ok"><Text weight="semibold">{words.kinds[found.kind]}</Text>{found.added_v1 && <Text type="supporting" color="secondary">{words.addedV1}</Text>}</div>;
}

function CheckResult({ done, models, notify, onClose, onChecked }: { done: Done; models: string; notify: Notify; onClose: () => void; onChecked: (done: Done) => void }) {
  const t = useT();
  const [checking, setChecking] = useState(false);
  const again = () => { setChecking(true); checkAt(done.id).then(onChecked).catch((e: Error) => notify(e.message)).finally(() => setChecking(false)); };
  const failure = done.ok ? null : t.models.failures[isFailure(t, done.reason) ? done.reason : 'unknown'];
  return (
    <>
      <ModelPropertiesBlock id={done.id} models={models} notify={notify} />
      {failure ? (
        <div className="model-result failed" role="alert"><Text weight="semibold">{t.models.own.checkFailed}</Text><Text type="supporting">{failure.fix}</Text>{done.detail && <Text type="supporting" color="secondary" wordBreak="break-word">{done.detail}</Text>}<Text type="supporting" color="secondary">{t.models.notUsedYet}</Text></div>
      ) : <div className="model-result ok"><Text weight="semibold">{t.models.verified}</Text><Text type="supporting" color="secondary">{t.models.verifiedHint}</Text></div>}
      <div className="row end">
        {failure && <Button variant="ghost" label={t.models.dropIt} onClick={() => { void api(`/connections/${done.id}`, 'DELETE').then(onClose).catch((e: Error) => notify(e.message)); }} />}
        <Button variant={failure ? 'secondary' : 'primary'} label={failure ? t.models.keepIt : t.models.done} onClick={onClose} />
        {failure && <Button variant="primary" label={t.models.own.checkAgain} isLoading={checking} isDisabled={checking} onClick={again} />}
      </div>
    </>
  );
}

function ModelPicks({ models, embedding, picked, onPick }: { models: string[]; embedding: string[]; picked: string[]; onPick: (ids: string[]) => void }) {
  const t = useT();
  const left = models.filter((id) => !picked.includes(id));
  return (
    <div className="own-models">
      <Text weight="medium">{t.models.modelIds}</Text>
      <Text type="supporting" color="secondary">{t.models.own.modelsHint}</Text>
      <span className="own-tokens">{picked.map((id) => <Token key={id} label={id} onRemove={() => onPick(picked.filter((one) => one !== id))} />)}</span>
      {left.length > 0 && <span className="own-tokens">{left.map((id) => <Token key={id} label={id} color="gray" onClick={() => onPick([...picked, id])} />)}</span>}
      {embedding.length > 0 && <Text type="supporting" color="secondary" wordBreak="break-word">{t.models.own.embeddingLeft(embedding.join(', '))}</Text>}
    </div>
  );
}

export function OwnAddressDialog({ start, onClose, notify }: { start: string; onClose: () => void; notify: Notify }) {
  const t = useT();
  const words = t.models.own;
  const [address, setAddress] = useState(start);
  const [secret, setSecret] = useState('');
  const [name, setName] = useState('');
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<Found | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const asked = useRef(0);
  const reachable = found?.found ? found : null;
  const edited = () => { asked.current += 1; setFound(null); setFinding(false); };
  const find = () => {
    asked.current += 1;
    const ask = asked.current;
    const current = () => ask === asked.current;
    setFinding(true);
    findAt(address.trim(), secret.trim())
      .then((answer) => { if (!current()) return; setFound(answer); if (answer.found) { setPicked(answer.models.slice(0, 1)); setName((was) => was || nameFor(t, answer, answer.base_url)); } })
      .catch((e: Error) => { if (current()) notify(e.message); }).finally(() => { if (current()) setFinding(false); });
  };
  const connect = () => {
    if (!reachable) return;
    setChecking(true);
    connectFound(reachable, picked, name.trim() || nameFor(t, reachable, reachable.base_url), secret.trim()).then(setDone).catch((e: Error) => notify(e.message)).finally(() => setChecking(false));
  };
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={DIALOG_WIDTH} maxHeight="88dvh" padding={4}>
      <DialogHeader title={words.title} subtitle={words.hint} onOpenChange={onClose} />
      <div className="form-body">
        {done ? <CheckResult done={done} models={picked.join(', ')} notify={notify} onClose={onClose} onChecked={setDone} /> : (
          <>
            <span className="row own-address"><span className="grow"><TextInput label={t.models.address} value={address} onChange={(next) => { setAddress(next); edited(); }} placeholder="http://localhost:8000" /></span><Button label={words.find} isLoading={finding} isDisabled={finding || !address.trim()} onClick={find} /></span>
            <TextInput label={words.key} description={t.models.keyOptional} type="password" value={secret} onChange={(next) => { setSecret(next); edited(); }} placeholder={words.keyPlaceholder} />
            <FoundLine found={found} missing={found && !found.found ? found.reason : null} />
            {reachable && <ModelPicks models={reachable.models} embedding={reachable.embedding} picked={picked} onPick={setPicked} />}
            {reachable && <TextInput label={t.models.nameLabel} description={t.models.nameHint} value={name} onChange={setName} />}
            <div className="row end">
              <Text type="supporting" color="secondary">{checking ? t.models.testing : t.models.testNote}</Text>
              <span className="spacer" />
              <Button variant="primary" label={t.models.connectAndTest} isLoading={checking} isDisabled={checking || !reachable || !picked.length} onClick={connect} />
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

function FoundServer({ offered, onConnect, notify }: { offered: Offered; onConnect: () => void; notify: Notify }) {
  const t = useT();
  const [found, setFound] = useState<Found | null>(null);
  useEffect(() => {
    let alive = true;
    if (offered.baseUrl) findAt(offered.baseUrl).then((answer) => { if (alive) setFound(answer); }).catch((e: Error) => { if (alive) notify(e.message); });
    return () => { alive = false; };
  }, [offered.baseUrl, notify]);
  const line = found?.found ? t.models.own.foundLine(hostOf(found.base_url), found.models.length, found.models.join(', ')) : t.models.serverFound;
  return (
    <section className="model-row local-model" aria-label={offered.name}>
      <div className="model-row-head">
        <ServiceIcon icon={offered.icon} name={offered.name} />
        <span className="plugin-text"><Text weight="semibold" maxLines={1}>{t.models.own.foundTitle(offered.name)}</Text><Text type="supporting" color="secondary" maxLines={2}>{line}</Text></span>
        <Button size="sm" variant="primary" label={t.models.connectShort} onClick={onConnect} />
      </div>
    </section>
  );
}

export function FoundServers({ connections, notify }: { connections: Connection[]; notify: Notify }) {
  const [offered] = useOffered();
  const [open, setOpen] = useState<string | null>(null);
  const waiting = (offered ?? []).filter((p) => p.onThisMachine && p.found && p.baseUrl && !connections.some((c) => c.provider === p.id));
  return (
    <>
      {waiting.map((p) => <FoundServer key={p.id} offered={p} onConnect={() => setOpen(p.baseUrl ?? '')} notify={notify} />)}
      {open !== null && <OwnAddressDialog start={open} onClose={() => setOpen(null)} notify={notify} />}
    </>
  );
}
