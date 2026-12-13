import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { command } from '../platform/api';
import { useT } from '../platform/i18n';
import { SchemaForm } from '../platform/SchemaForm';
import { useBusy } from '../platform/useBusy';
import { ConnectFrame } from './Catalog';
import { ConnSection, type RowSpec } from './ConnectionRows';

type Notify = (m: string) => void;
interface Way { id: string; kind: 'stdio' | 'http'; label: string; target: string; settings: Record<string, unknown> | null }
export interface Offer { name: string; title: string; description: string; version: string; website: string; status: string; ways: Way[] }
interface Page { servers: Offer[]; next: string }
interface Installed { id: string; ok: boolean; detail: string }

const SEARCH_DELAY_MS = 350;
const MIN_SEARCH = 3;
const REGISTRY_CAP = 6;

function useRegistry(wanted: string) {
  const [page, setPage] = useState<Page>({ servers: [], next: '' });
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState('');
  const search = wanted.length >= MIN_SEARCH ? wanted : '';
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      setLoading(true);
      command<Page>('mcp_registry.search', { search }).then((found) => { if (alive) { setPage(found); setFailed(''); } }).catch((e: Error) => { if (alive) setFailed(e.message); }).finally(() => { if (alive) setLoading(false); });
    }, SEARCH_DELAY_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [search]);
  const more = () => {
    setLoading(true);
    command<Page>('mcp_registry.search', { search, cursor: page.next }).then((found) => setPage((before) => ({ servers: [...before.servers, ...found.servers], next: found.next }))).catch((e: Error) => setFailed(e.message)).finally(() => setLoading(false));
  };
  return { page, loading, failed, more };
}

function RegistryDialog({ offer, onClose, notify }: { offer: Offer; onClose: () => void; notify: Notify }) {
  const t = useT();
  const [wayId, setWayId] = useState(offer.ways[0]?.id ?? '');
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [outcome, setOutcome] = useState<Installed | null>(null);
  const { busy, run } = useBusy(notify);
  const way = offer.ways.find((one) => one.id === wayId);
  const install = () => run(() => command<Installed>('mcp_registry.install', { name: offer.name, version: offer.version, way: wayId, values }), setOutcome);
  return (
    <ConnectFrame name={offer.title} hint={offer.description} onClose={onClose}>
      {offer.status === 'deprecated' && <Text color="secondary">{t.registry.deprecated}</Text>}
      {offer.ways.length > 1 && <Selector label={t.registry.way} value={wayId} onChange={(next) => { if (next) { setWayId(next); setValues({}); } }} options={offer.ways.map((one) => ({ value: one.id, label: `${t.settings.kinds[one.kind]} · ${one.label}` }))} />}
      {way && <div className="registry-target"><Text type="supporting" color="secondary">{way.kind === 'http' ? t.settings.url : t.settings.command}</Text><code>{way.target}</code></div>}
      {way?.kind === 'stdio' && <Text type="supporting" color="secondary">{t.registry.runsHere}</Text>}
      {way?.settings && <SchemaForm key={way.id} schema={way.settings} values={values} onChange={setValues} projectId="" notify={notify} isPreview />}
      {outcome && <div className={`model-result ${outcome.ok ? 'ok' : 'failed'}`}><Text weight="semibold">{outcome.ok ? t.settings.ok : t.settings.failed}</Text>{outcome.detail && <Text type="supporting" color="secondary" wordBreak="break-word">{outcome.detail}</Text>}</div>}
      <div className="row end">
        {offer.website && <Button variant="ghost" label={t.registry.site} onClick={() => window.open(offer.website, '_blank', 'noopener')} />}
        <span className="spacer" />
        {outcome ? <Button variant="primary" label={t.common.close} onClick={onClose} /> : <Button variant="primary" label={t.models.connectAndTest} isLoading={busy} isDisabled={busy || !way} onClick={install} />}
      </div>
    </ConnectFrame>
  );
}

export function RegistrySection({ wanted, known, notify }: { wanted: string; known: string[]; notify: Notify }) {
  const t = useT();
  const { page, loading, failed, more } = useRegistry(wanted);
  const search = wanted.length >= MIN_SEARCH;
  const [opened, setOpened] = useState<Offer | null>(null);
  const rows = page.servers.filter((offer) => !known.some((target) => offer.ways.some((way) => way.target === target))).map((offer): RowSpec => ({
    key: offer.name, name: offer.title, sub: [offer.description, [...new Set(offer.ways.map((way) => t.settings.kinds[way.kind]))].join(' / ')].filter(Boolean).join(' · '),
    action: { label: t.models.connectShort, run: () => setOpened(offer) },
  }));
  return (
    <>
      <ConnSection
        title={t.registry.title} rows={rows} cap={search ? undefined : REGISTRY_CAP} empty={loading ? t.registry.loading : failed || t.registry.none}
        extra={page.next ? <Button size="sm" variant="ghost" label={t.registry.more} isDisabled={loading} onClick={more} /> : undefined}
      />
      {opened && <RegistryDialog key={opened.name} offer={opened} onClose={() => setOpened(null)} notify={notify} />}
    </>
  );
}
