import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, routeBody, routeOptions, type Project, type State, type Webhook, type WebhookDelivery } from '../platform/api';
import { ask } from '../platform/confirm';
import { FormCard } from '../platform/FormList';
import { useT, type Dict } from '../platform/i18n';
import { More } from '../platform/More';
import { showTask } from '../platform/route';
import { SettingGroup } from '../platform/SettingRows';
import { addSettingsPart } from '../platform/settingsParts';

const DESCRIPTION_ROWS = 3;
const ACCEPTED = 'accepted';

type Draft = { id?: string; name: string; title: string; description: string; pipeline_id: string; agent_id: string };
interface Props { project: Project; state: State; notify: (m: string) => void }

const clock = (t: Dict, at: number) => new Date(at).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const outcomeOf = (t: Dict, outcome: string) => Object.entries(t.webhooks.outcomes).find(([key]) => key === outcome)?.[1] ?? outcome;
const addressOf = (hook: Webhook) => `${window.location.origin}${hook.path}`;
const call = <T,>(name: string, input: object) => api<{ output: T }>(`/commands/${name}`, 'POST', input).then((r) => r.output);
const draftOf = (hook: Webhook): Draft => ({ id: hook.id, name: hook.name, title: hook.title, description: hook.description, pipeline_id: hook.pipeline_id ?? '', agent_id: hook.agent_id ?? '' });
const routeValue = (d: Draft) => (d.agent_id ? `a:${d.agent_id}` : d.pipeline_id ? `p:${d.pipeline_id}` : '');

function useWebhooks(project: Project, state: State) {
  const [list, setList] = useState<Webhook[] | null>(null);
  const reload = useCallback(() => { call<Webhook[]>('webhook.list', { project_id: project.id }).then(setList).catch(() => setList([])); }, [project.id]);
  useEffect(reload, [reload, state]);
  return [list, reload] as const;
}

export function WebhookSettings({ project, state, notify }: Props) {
  const t = useT();
  const [list, reload] = useWebhooks(project, state);
  const [editing, setEditing] = useState<Draft | null>(null);
  const done = () => { setEditing(null); reload(); };
  const blank: Draft = { name: t.webhooks.firstName, title: '{{event.issue.title}}', description: '', pipeline_id: '', agent_id: '' };
  return (
    <SettingGroup title={t.webhooks.title} hint={t.webhooks.hint} mark="webhooks">
      {list && !list.length && !editing && <div className="set-free"><Text type="supporting" color="secondary">{t.webhooks.none}</Text></div>}
      {list?.map((hook) => (editing?.id === hook.id
        ? <div key={hook.id} className="set-free"><WebhookForm project={project} state={state} from={editing} notify={notify} onDone={done} /></div>
        : <WebhookRow key={hook.id} hook={hook} notify={notify} onEdit={() => setEditing(draftOf(hook))} onChanged={reload} />))}
      <div className="set-free">
        {editing && !editing.id
          ? <WebhookForm project={project} state={state} from={editing} notify={notify} onDone={done} />
          : <Button size="sm" variant="secondary" label={t.webhooks.add} onClick={() => setEditing(blank)} />}
      </div>
    </SettingGroup>
  );
}

function WebhookRow({ hook, notify, onEdit, onChanged }: { hook: Webhook; notify: (m: string) => void; onEdit: () => void; onChanged: () => void }) {
  const t = useT();
  const fail = (e: Error) => notify(e.message);
  const copy = (text: string, said: string) => navigator.clipboard.writeText(text).then(() => notify(said)).catch(fail);
  const copySecret = () => { call<{ secret: string }>('webhook.secret', { id: hook.id }).then((r) => copy(r.secret, t.webhooks.secretCopied)).catch(fail); };
  const rotate = async () => { if (await ask(t.webhooks.rotateConfirm(hook.name), t.webhooks.rotate)) call<{ secret: string }>('webhook.rotate', { id: hook.id }).then((r) => copy(r.secret, t.webhooks.rotated)).then(onChanged).catch(fail); };
  const revoke = async () => { if (await ask(t.webhooks.revokeConfirm(hook.name), t.webhooks.revoke)) call('webhook.remove', { id: hook.id }).then(onChanged).catch(fail); };
  const last = hook.deliveries[0];
  return (
    <div className="pref-row wide hook-row">
      <div className="hook-row-head">
        <span className="pref-row-text">
          <Text weight="medium" maxLines={1}>{hook.name}</Text>
          <Text type="supporting" color="secondary" maxLines={1}>{last ? `${outcomeOf(t, last.outcome)} · ${t.webhooks.lastAt(clock(t, last.received))}` : t.webhooks.deliveries(0)}</Text>
        </span>
        <span className="hook-row-actions">
          <Button size="sm" variant="secondary" label={t.webhooks.copyAddress} onClick={() => { void copy(addressOf(hook), t.webhooks.addressCopied); }} />
          <Button size="sm" variant="secondary" label={t.webhooks.copySecret} onClick={copySecret} />
          <More label={t.webhooks.edit} alignment="end" items={[{ label: t.webhooks.edit, onClick: onEdit }, { label: t.webhooks.rotate, onClick: () => { void rotate(); } }, { label: t.webhooks.revoke, onClick: () => { void revoke(); } }]} />
        </span>
      </div>
      <code className="hook-address" title={addressOf(hook)}>{addressOf(hook)}</code>
      {hook.deliveries.length > 0 && <Deliveries hook={hook} list={hook.deliveries} />}
    </div>
  );
}

function Deliveries({ hook, list }: { hook: Webhook; list: WebhookDelivery[] }) {
  const t = useT();
  return (
    <details className="hook-deliveries">
      <summary><Text type="supporting" color="secondary">{t.webhooks.deliveries(list.length)}</Text></summary>
      <ul>
        {list.map((one) => (
          <li key={one.id} className={one.outcome === ACCEPTED ? '' : 'refused'}>
            <span className="hook-when">{clock(t, one.received)}</span>
            <span className="hook-what">{outcomeOf(t, one.outcome)}{one.kind ? ` · ${one.kind}` : ''}</span>
            <span className="hook-id" title={one.delivery}>{one.delivery || '—'}</span>
            <span className="hook-task">{one.task_id && <Button size="sm" variant="ghost" label={t.webhooks.openTask} onClick={() => { if (one.task_id) showTask(hook.project_id, one.task_id); }} />}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function WebhookForm({ project, state, from, notify, onDone }: Props & { from: Draft; onDone: () => void }) {
  const t = useT();
  const [d, setD] = useState<Draft>(from);
  const set = (fields: Partial<Draft>) => setD((now) => ({ ...now, ...fields }));
  const fail = (e: Error) => notify(e.message);
  const save = () => call('webhook.save', { ...d, project_id: project.id, pipeline_id: d.pipeline_id || null, agent_id: d.agent_id || null }).then(() => { notify(t.webhooks.saved(d.name)); onDone(); }).catch(fail);
  const revoke = async () => { if (from.id && await ask(t.webhooks.revokeConfirm(from.name), t.webhooks.revoke)) call('webhook.remove', { id: from.id }).then(onDone).catch(fail); };
  return (
    <FormCard
      name={d.name} onName={(name) => set({ name })} stored={!!from.id} removeLabel={t.webhooks.revoke} onRemove={() => { void revoke(); }} onCancel={onDone}
      canSave={!!d.name.trim() && !!d.title.trim() && (!from.id || JSON.stringify(d) !== JSON.stringify(from))} onSave={() => { void save(); }}
      more={from.id && <Button size="sm" variant="ghost" label={t.common.cancel} onClick={onDone} />}
      beside={<Selector label={t.webhooks.route} value={routeValue(d)} onChange={(v) => set(v ? { pipeline_id: '', agent_id: '', ...routeBody(v) } : { pipeline_id: '', agent_id: '' })} options={[{ value: '', label: t.webhooks.routeAuto }, ...routeOptions(state, t)]} />}
    >
      <TextInput label={t.webhooks.taskTitle} description={t.webhooks.taskTitleHint} value={d.title} onChange={(title) => set({ title })} />
      <TextArea label={t.webhooks.description} value={d.description} onChange={(description) => set({ description })} rows={DESCRIPTION_ROWS} />
    </FormCard>
  );
}

addSettingsPart({ id: 'webhooks', section: 'automation', component: WebhookSettings });
