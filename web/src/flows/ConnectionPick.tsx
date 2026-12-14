import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { shownNameKey } from '../../../server/src/platform/names.shared';
import { AUTHOR_CONNECTION, type ServiceSpec } from '../../../server/src/services/services.shared';
import { connectionOf, partsOf, serviceOfRef, services, stepType, type ServiceConnection, type State } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { ServiceIcon } from '../platform/ServiceIcon';
import { Catalog } from '../settings/Catalog';
import { ServiceDialog, nameOf, stateOf, stateText, type Made } from '../settings/Services';
import type { StageData } from './Flow';

type Settings = Pick<StageData, 'settings'>;
interface Picked { id: string; name: string }
const DOT = { ok: 'success', failed: 'error', unchecked: 'warning' } as const;
const CATALOG_WIDTH = 560;
const ACTION_INPUT_KEY = /^in_/;

interface Can { actions: number; events: number }
const canOf = (serviceId: string): Can => partsOf(serviceId).reduce((sum, part) => ({ actions: sum.actions + (part.surface?.actions?.length ?? 0), events: sum.events + (part.surface?.events?.length ?? 0) }), { actions: 0, events: 0 });
const canText = (t: Dict, can: Can) => [can.actions ? t.steps.canActions(can.actions) : '', can.events ? t.steps.canEvents(can.events) : ''].filter(Boolean).join(' · ') || t.steps.canRequests;

function Row({ connection, picked, onPick }: { connection: ServiceConnection; picked: boolean; onPick: () => void }) {
  const t = useT();
  const spec = services().find((s) => s.id === connection.service);
  const state = stateOf(connection);
  return (
    <button type="button" role="radio" aria-checked={picked} className={`conn-pick-row${picked ? ' on' : ''}`} onClick={onPick}>
      <ServiceIcon icon={spec?.icon} name={connection.name} />
      <span className="plugin-text">
        <Text weight="semibold" maxLines={1}>{connection.name}</Text>
        <Text type="supporting" color="secondary" maxLines={1}>{[spec ? nameOf(t, spec) : connection.service, canText(t, canOf(connection.service))].join(' · ')}</Text>
      </span>
      <span className="conn-pick-state"><StatusDot variant={DOT[state]} label={stateText(t, connection)} /><Text type="supporting" color="secondary">{stateText(t, connection)}</Text></span>
    </button>
  );
}

function ConnectNew({ specs, connections, onMade, notify }: { specs: ServiceSpec[]; connections: ServiceConnection[]; onMade: (connection: Made, service: string) => void; notify: (m: string) => void }) {
  const t = useT();
  const [stage, setStage] = useState<'closed' | 'catalog' | ServiceSpec>('closed');
  const entries = specs.map((s) => ({ id: s.id, icon: s.icon, name: nameOf(t, s), popular: s.popular, hint: canText(t, canOf(s.id)) }));
  const close = () => setStage('closed');
  return (
    <>
      <Button size="sm" variant="secondary" label={t.steps.connectNew} onClick={() => setStage('catalog')} />
      {stage === 'catalog' && (
        <Dialog isOpen onOpenChange={(open) => !open && close()} purpose="form" width={CATALOG_WIDTH} maxHeight="88dvh" padding={4}>
          <DialogHeader title={t.steps.connectNewTitle} subtitle={t.steps.connectNewHint} onOpenChange={close} />
          <div className="form-body"><Catalog title={t.services.add} search={t.services.search} entries={entries} onPick={(id) => setStage(specs.find((s) => s.id === id) ?? 'closed')} /></div>
        </Dialog>
      )}
      {typeof stage === 'object' && <ServiceDialog editing={{ spec: stage }} connections={connections} onClose={close} onMade={(made) => onMade(made, stage.id)} notify={notify} />}
    </>
  );
}

function AuthorRow({ service, picked, onPick }: { service: string; picked: boolean; onPick: () => void }) {
  const t = useT();
  const spec = services().find((s) => s.id === service);
  const name = spec ? nameOf(t, spec) : service;
  return (
    <button type="button" role="radio" aria-checked={picked} className={`conn-pick-row${picked ? ' on' : ''}`} onClick={onPick}>
      <ServiceIcon icon={spec?.icon} name={name} />
      <span className="plugin-text">
        <Text weight="semibold" maxLines={1}>{t.steps.authorConnection(name)}</Text>
        <Text type="supporting" color="secondary" maxLines={2}>{t.steps.authorConnectionLine}</Text>
      </span>
    </button>
  );
}

const withoutInputs = (settings: Record<string, string> | undefined) => Object.fromEntries(Object.entries(settings ?? {}).filter(([key]) => !ACTION_INPUT_KEY.test(key)));

interface Props { shared: { label: string; description: string | undefined; value: string }; data: Settings & { kind: string }; set: (f: Settings) => void; state: State }
export function ConnectionPick({ shared, data, set, state }: Props) {
  const t = useT();
  const [failed, setFailed] = useState('');
  const wantsActions = stepType(data.kind)?.settings.some((setting) => setting.pick === 'action') === true;
  const fits = (serviceId: string) => !wantsActions || canOf(serviceId).actions > 0;
  const offered = state.service_connections.filter((c) => c.shared && fits(c.service));
  const authorServices = [...new Set(state.service_connections.map((c) => c.service))].filter(fits);
  const current = connectionOf(offered, shared.value);
  const currentService = serviceOfRef(offered, shared.value);
  const pick = (chosen: Picked) => {
    const sameService = serviceOfRef(state.service_connections, chosen.id) === currentService;
    set({ settings: { ...(sameService ? data.settings : withoutInputs(data.settings)), connection: chosen.id, [shownNameKey('connection')]: chosen.name, ...(sameService ? {} : { action: '' }) } });
  };
  const pickAuthor = (service: string) => { const spec = services().find((s) => s.id === service); pick({ id: `${AUTHOR_CONNECTION}${service}`, name: t.steps.authorConnection(spec ? nameOf(t, spec) : service) }); };
  return (
    <div className="conn-pick">
      <Text type="label">{shared.label}</Text>
      {shared.description && <Text type="supporting" color="secondary">{shared.description}</Text>}
      {shared.value && !currentService && <div className="conn-pick-gone" role="status"><Text type="supporting">{t.steps.connectionGone(data.settings?.[shownNameKey('connection')] || shared.value)}</Text></div>}
      {offered.length + authorServices.length > 0
        ? (
          <div className="conn-pick-list" role="radiogroup" aria-label={shared.label}>
            {offered.map((c) => <Row key={c.id} connection={c} picked={c.id === current?.id} onPick={() => pick(c)} />)}
            {authorServices.map((service) => <AuthorRow key={service} service={service} picked={shared.value === `${AUTHOR_CONNECTION}${service}`} onPick={() => pickAuthor(service)} />)}
          </div>
        )
        : <Text type="supporting" color="secondary">{wantsActions ? t.steps.noActionServices : t.steps.noServices}</Text>}
      <ConnectNew specs={services().filter((s) => fits(s.id))} connections={state.service_connections} onMade={(made, service) => (made.shared ? pick(made) : pickAuthor(service))} notify={setFailed} />
      {failed && <span className="conn-pick-failed" role="alert"><Text type="supporting">{failed}</Text></span>}
    </div>
  );
}
