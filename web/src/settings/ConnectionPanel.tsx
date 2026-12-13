import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { actionEffect, ACTION_EFFECTS, wordsIn, type ActionEffect, type ServiceSpec } from '../../../server/src/services/services.shared';
import { api, partsOf, type Pipeline, type ServiceConnection } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { ServiceIcon } from '../platform/ServiceIcon';
import { showPipeline } from '../platform/route';
import { ROW_STATES } from './ConnectionRows';
import { ServiceForm, nameOf, stateOf, stateText, wordsOf } from './Services';
import { HostAccess, type HostService } from './HostAccess';
import { HostSignIn } from './HostSignIn';

const PANEL_WIDTH = 520;
type Notify = (message: string) => void;
interface Use { pipeline: Pipeline; step: string }

const usesOf = (connection: ServiceConnection, pipelines: Pipeline[]): Use[] => pipelines.flatMap((pipeline) => pipeline.stages
  .filter((stage) => { const ref = stage.settings?.connection; return ref === connection.id || ref === connection.name; })
  .map((stage) => ({ pipeline, step: stage.name })));

function Abilities({ spec }: { spec: ServiceSpec }) {
  const t = useT();
  const actions = partsOf(spec.id).flatMap((part) => part.surface?.actions ?? []);
  const events = partsOf(spec.id).flatMap((part) => part.surface?.events ?? []);
  const byEffect = (effect: ActionEffect) => actions.filter((action) => actionEffect(action) === effect);
  if (!actions.length && !events.length) return <Text color="secondary">{t.steps.canRequests}</Text>;
  return (
    <div className="conn-abilities">
      {ACTION_EFFECTS.map((effect) => byEffect(effect).length > 0 && (
        <div key={effect} className={`conn-ability ${effect}`}>
          <Text type="supporting" weight="semibold">{t.services.effects[effect]}</Text>
          <ul>{byEffect(effect).map((action) => <li key={action.id}>{wordsIn(action.name, t.lang)}</li>)}</ul>
        </div>
      ))}
      {events.length > 0 && (
        <div className="conn-ability">
          <Text type="supporting" weight="semibold">{t.services.eventsTitle}</Text>
          <ul>{events.map((event) => <li key={event.id}>{wordsIn(event.name, t.lang)}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

function Uses({ uses }: { uses: Use[] }) {
  const t = useT();
  if (!uses.length) return <Text color="secondary">{t.services.notUsed}</Text>;
  return <ul className="conn-uses">{uses.map((use) => <li key={`${use.pipeline.id}:${use.step}`}><button type="button" className="link" onClick={() => showPipeline(use.pipeline.id)}>{use.pipeline.name}</button><Text color="secondary"> · {use.step}</Text></li>)}</ul>;
}

function Head({ t, spec, connection }: { t: Dict; spec: ServiceSpec; connection: ServiceConnection }) {
  const state = stateOf(connection);
  return (
    <div className="conn-panel-head">
      <span className="conn-tile"><ServiceIcon icon={spec.icon} name={connection.name} /></span>
      <span className="conn-row-text">
        <Text weight="semibold">{connection.name}</Text>
        <span className="conn-row-state"><StatusDot variant={ROW_STATES[state]} label={stateText(t, connection)} /><Text type="supporting" color="secondary">{stateText(t, connection)}</Text></span>
        {connection.account && <Text type="supporting" color="secondary">{t.services.connectedAs(connection.account)}</Text>}
        <Text type="supporting" color="secondary">{connection.shared ? t.services.sharedLine : t.services.yourLine}</Text>
        {state === 'failed' && <Text type="supporting" color="secondary">{wordsOf(t, connection.reason).fix}</Text>}
      </span>
    </div>
  );
}

const hostOf = (service: string): HostService | null => (service === 'github' || service === 'gitlab' ? service : null);

function AppAccess({ host, connection, notify }: { host: HostService; connection: ServiceConnection; notify: Notify }) {
  const t = useT();
  const [reconnecting, setReconnecting] = useState(false);
  const revoked = !connection.ok && connection.reason === 'sign_in';
  return (
    <section>
      <Text weight="semibold">{t.access.title}</Text>
      {revoked && (
        <div className="conn-reconnect" role="alert">
          <span className="conn-row-text"><Text weight="semibold">{t.access.reconnectTitle}</Text><Text type="supporting" color="secondary">{t.access.reconnectLine}</Text></span>
          <Button size="sm" variant="primary" label={t.access.reconnect} onClick={() => setReconnecting(true)} />
        </div>
      )}
      {!revoked && <HostAccess service={host} connection={connection.id} />}
      {reconnecting && <HostSignIn service={host} site={connection.values.site ?? ''} reconnect={connection.id} onClose={() => setReconnecting(false)} notify={notify} />}
    </section>
  );
}

export function ConnectionPanel({ spec, connection, connections, pipelines, onClose, notify }: { spec: ServiceSpec; connection: ServiceConnection; connections: ServiceConnection[]; pipelines: Pipeline[]; onClose: () => void; notify: Notify }) {
  const t = useT();
  const [checking, setChecking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const uses = usesOf(connection, pipelines);
  const host = hostOf(spec.id);
  const check = () => { setChecking(true); api(`/services/${connection.id}/check`, 'POST').catch((e: Error) => notify(e.message)).finally(() => setChecking(false)); };
  const remove = () => { api(`/services/${connection.id}`, 'DELETE').then(onClose).catch((e: Error) => notify(e.message)); };
  return (
    <Drawer isOpen onOpenChange={(open) => !open && onClose()} side="end" width={PANEL_WIDTH} label={connection.name} padding={4}>
      <DrawerHeader title={nameOf(t, spec)} subtitle={spec.about ? wordsIn(spec.about, t.lang) : undefined} onOpenChange={onClose} />
      <div className="conn-panel-body">
        <Head t={t} spec={spec} connection={connection} />
        <div className="row">
          <Button size="sm" label={t.connections.check} isLoading={checking} onClick={check} />
          <span className="spacer" />
          {!leaving && <Button size="sm" variant="ghost" label={t.models.disconnect} onClick={() => setLeaving(true)} />}
        </div>
        {leaving && (
          <div className="conn-leave">
            <Text>{uses.length ? t.services.disconnectUsed(connection.name, uses.length) : t.services.disconnectConfirm(connection.name)}</Text>
            <div className="row end"><Button size="sm" variant="ghost" label={t.common.cancel} onClick={() => setLeaving(false)} /><Button size="sm" variant="destructive" label={t.models.disconnect} onClick={remove} /></div>
          </div>
        )}
        {host && connection.oauth && <AppAccess host={host} connection={connection} notify={notify} />}
        <section><Text weight="semibold">{t.services.canTitle}</Text><Abilities spec={spec} /></section>
        <section><Text weight="semibold">{t.services.usedTitle}</Text><Uses uses={uses} /></section>
        {!(host && connection.oauth) && (
          <details className="conn-signin" open={stateOf(connection) === 'failed'}>
            <summary><Text weight="semibold">{t.services.signInTitle}</Text></summary>
            <div className="form-body"><ServiceForm editing={{ spec, current: connection }} connections={connections} onClose={onClose} notify={notify} removable={false} /></div>
          </details>
        )}
      </div>
    </Drawer>
  );
}
