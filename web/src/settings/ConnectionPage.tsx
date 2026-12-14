import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Badge } from '@astryxdesign/core/Badge';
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
import { ask } from '../platform/confirm';
import { More } from '../platform/More';
import { SettingGroup, SettingLink, SettingRow } from '../platform/SettingRows';
import { SettingsFrame, type Crumb, type SearchEntry } from '../platform/SettingsFrame';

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
  if (!uses.length) return <SettingRow label={t.services.notUsed}><span /></SettingRow>;
  return <>{uses.map((use) => <SettingLink key={`${use.pipeline.id}:${use.step}`} label={use.pipeline.name} hint={use.step} onOpen={() => showPipeline(use.pipeline.id)} />)}</>;
}

function Facts({ t, connection }: { t: Dict; connection: ServiceConnection }) {
  const state = stateOf(connection);
  return (
    <SettingGroup>
      <SettingRow label={t.services.stateTitle} hint={state === 'failed' ? wordsOf(t, connection.reason).fix : undefined}><span className="conn-row-state"><StatusDot variant={ROW_STATES[state]} label={stateText(t, connection)} /><Text type="supporting" color="secondary">{stateText(t, connection)}</Text></span></SettingRow>
      {connection.account && <SettingRow label={t.services.accountTitle}><Text type="supporting" color="secondary">{connection.account}</Text></SettingRow>}
      <SettingRow label={t.services.whoseTitle}><Text type="supporting" color="secondary">{connection.shared ? t.services.sharedLine : t.services.yourLine}</Text></SettingRow>
    </SettingGroup>
  );
}

const hostOf = (service: string): HostService | null => (service === 'github' || service === 'gitlab' ? service : null);

function AppAccess({ host, connection, notify }: { host: HostService; connection: ServiceConnection; notify: Notify }) {
  const t = useT();
  const [reconnecting, setReconnecting] = useState(false);
  const revoked = !connection.ok && connection.reason === 'sign_in';
  return (
    <SettingGroup title={t.access.title}>
      {revoked && (
        <div className="conn-reconnect" role="alert">
          <span className="conn-row-text"><Text weight="semibold">{t.access.reconnectTitle}</Text><Text type="supporting" color="secondary">{t.access.reconnectLine}</Text></span>
          <Button size="sm" variant="primary" label={t.access.reconnect} onClick={() => setReconnecting(true)} />
        </div>
      )}
      {!revoked && <div className="set-free"><HostAccess service={host} connection={connection.id} /></div>}
      {reconnecting && <HostSignIn service={host} site={connection.values.site ?? ''} reconnect={connection.id} onClose={() => setReconnecting(false)} notify={notify} />}
    </SettingGroup>
  );
}

interface PageProps { spec: ServiceSpec; connection: ServiceConnection; connections: ServiceConnection[]; pipelines: Pipeline[]; trail: Crumb[]; search: SearchEntry[]; onClose: () => void; notify: Notify }
export function ConnectionPage({ spec, connection, connections, pipelines, trail, search, onClose, notify }: PageProps) {
  const t = useT();
  const [checking, setChecking] = useState(false);
  const uses = usesOf(connection, pipelines);
  const host = hostOf(spec.id);
  const state = stateOf(connection);
  const check = () => { setChecking(true); api(`/services/${connection.id}/check`, 'POST').catch((e: Error) => notify(e.message)).finally(() => setChecking(false)); };
  const remove = async () => {
    if (!(await ask(uses.length ? t.services.disconnectUsed(connection.name, uses.length) : t.services.disconnectConfirm(connection.name), t.models.disconnect))) return;
    api(`/services/${connection.id}`, 'DELETE').then(onClose).catch((e: Error) => notify(e.message));
  };
  const actions = (
    <span className="agent-actions">
      <Button size="sm" label={t.connections.check} isLoading={checking} onClick={check} />
      <More label={t.agents.moreActions} alignment="end" items={[{ label: t.models.disconnect, onClick: () => { void remove(); } }]} />
    </span>
  );
  return (
    <SettingsFrame trail={trail} title={connection.name} icon={<span className="conn-tile"><ServiceIcon icon={spec.icon} name={connection.name} /></span>} badge={<Badge variant={state === 'ok' ? 'success' : state === 'failed' ? 'error' : 'neutral'} label={stateText(t, connection)} />} lead={spec.about ? wordsIn(spec.about, t.lang) : nameOf(t, spec)} aside={actions} search={search}>
      <Facts t={t} connection={connection} />
      {host && connection.oauth && <AppAccess host={host} connection={connection} notify={notify} />}
      <SettingGroup title={t.services.canTitle}><div className="set-free"><Abilities spec={spec} /></div></SettingGroup>
      <SettingGroup title={t.services.usedTitle}><Uses uses={uses} /></SettingGroup>
      {!(host && connection.oauth) && (
        <SettingGroup title={t.services.signInTitle}>
          <div className="set-free form-body"><ServiceForm editing={{ spec, current: connection }} connections={connections} onClose={onClose} notify={notify} removable={false} /></div>
        </SettingGroup>
      )}
    </SettingsFrame>
  );
}
