import { addSettingsPart } from '../platform/settingsParts';
import { useState, type ReactNode } from 'react';
import { FormCard, FormList } from '../platform/FormList';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, routeBody, routeOptions, type Project, type State, type Trigger } from '../platform/api';
import { ask } from '../platform/confirm';
import { useT, type Dict } from '../platform/i18n';
import { InsertValue, type ValueItems } from './StepValues';
import { EventStart, eventOfDraft, useEventValues } from './TriggerEvent';

const EVENT = 'event';
const PRESETS = ['hourly', 'daily', 'weekdays', 'weekly', 'custom', EVENT] as const;
type Preset = (typeof PRESETS)[number];
const DAYS: Record<Exclude<Preset, 'hourly' | 'custom' | typeof EVENT>, string> = { daily: '*', weekdays: '1-5', weekly: '1' };
const DEFAULT_TIME = '09:00';
const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const TIMED = /^(\d{1,2}) (\d{1,2}) \* \* (\*|1-5|1)$/;
const DESCRIPTION_ROWS = 3;
const TWO_DIGITS = 2;

function shapeOf(cron: string): { preset: Preset; time: string } {
  if (cron === '0 * * * *') return { preset: 'hourly', time: DEFAULT_TIME };
  const [, minute, hour, days] = TIMED.exec(cron) ?? [];
  const preset = (['daily', 'weekdays', 'weekly'] as const).find((p) => DAYS[p] === days);
  if (!preset || minute === undefined || hour === undefined) return { preset: 'custom', time: DEFAULT_TIME };
  return { preset, time: `${hour.padStart(TWO_DIGITS, '0')}:${minute.padStart(TWO_DIGITS, '0')}` };
}

function cronOf(preset: Preset, time: string, custom: string): string | null {
  if (preset === EVENT) return '';
  if (preset === 'custom') return custom.trim() || null;
  if (preset === 'hourly') return '0 * * * *';
  const [, hour, minute] = TIME.exec(time.trim()) ?? [];
  return hour === undefined || minute === undefined ? null : `${Number(minute)} ${Number(hour)} * * ${DAYS[preset]}`;
}

const clock = (t: Dict, at: number) => new Date(at).toLocaleString(t.time.locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

type Draft = Pick<Trigger, 'name' | 'cron' | 'title' | 'description' | 'enabled' | 'connection' | 'event' | 'inputs'> & { id?: string; pipeline_id: string; agent_id: string };
const draftOf = (one: Trigger): Draft => ({ id: one.id, name: one.name, cron: one.cron, title: one.title, description: one.description, enabled: one.enabled, connection: one.connection, event: one.event, inputs: one.inputs, pipeline_id: one.pipeline_id ?? '', agent_id: one.agent_id ?? '' });
const routeValue = (d: Draft) => (d.agent_id ? `a:${d.agent_id}` : d.pipeline_id ? `p:${d.pipeline_id}` : '');
const EMPTY: Draft = { name: '', cron: '0 9 * * 1-5', title: '', description: '', pipeline_id: '', agent_id: '', enabled: true, connection: '', event: '', inputs: {} };

export function TriggerSettings({ project, state, notify }: { project: Project; state: State; notify: (m: string) => void }) {
  const t = useT();
  const own = (state.triggers ?? []).filter((one) => one.project_id === project.id);
  return (
    <FormList title={t.triggers.title} hint={t.triggers.hint} addLabel={t.triggers.add} blank={(done) => <TriggerForm project={project} state={state} from={{ ...EMPTY, name: t.triggers.firstName }} notify={notify} onDone={done} />}>
      {own.map((one) => <TriggerForm key={one.id} project={project} state={state} from={draftOf(one)} saved={one} notify={notify} />)}
    </FormList>
  );
}

function Valued({ on, children, ...rest }: { on: boolean; value: string; put: (value: string) => void; items: ValueItems; children: ReactNode }) {
  return on ? <InsertValue {...rest}>{children}</InsertValue> : <>{children}</>;
}

interface PartProps { d: Draft; set: (fields: Partial<Draft>) => void; byEvent: boolean }
function TaskTexts({ d, set, byEvent, items }: PartProps & { items: ValueItems }) {
  const t = useT();
  return (
    <>
      <Valued on={byEvent} value={d.title} put={(title) => set({ title })} items={items}>
        <TextInput label={t.triggers.taskTitle} description={byEvent ? t.triggers.taskTitleEventHint : t.triggers.taskTitleHint} value={d.title} onChange={(title) => set({ title })} placeholder={byEvent ? t.triggers.examples.eventTitle : t.triggers.examples.title} />
      </Valued>
      <Valued on={byEvent} value={d.description} put={(description) => set({ description })} items={items}>
        <TextArea label={t.triggers.description} value={d.description} onChange={(description) => set({ description })} rows={DESCRIPTION_ROWS} placeholder={t.triggers.examples.description} />
      </Valued>
    </>
  );
}

function StartState({ d, set, byEvent, saved }: PartProps & { saved: Trigger | undefined }) {
  const t = useT();
  const next = (at: number) => (byEvent ? t.triggers.nextCheck(clock(t, at)) : t.triggers.next(clock(t, at)));
  return (
    <>
      {saved?.problem && <Text type="supporting" color="secondary">{saved.problem}</Text>}
      <div className="row trigger-state">
        <Switch label={t.triggers.enabled} value={d.enabled} onChange={(enabled) => set({ enabled })} />
        {saved && <Text type="supporting" color="secondary" hasTabularNumbers>{saved.next ? next(saved.next) : t.triggers.off}{saved.last_fired ? ` · ${t.triggers.last(clock(t, saved.last_fired))}` : ''}</Text>}
      </div>
    </>
  );
}

interface FormProps { project: Project; state: State; from: Draft; saved?: Trigger; notify: (m: string) => void; onDone?: () => void }
function TriggerForm({ project, state, from, saved, notify, onDone }: FormProps) {
  const t = useT();
  const [d, setD] = useState<Draft>(from);
  const [preset, setPreset] = useState<Preset>(from.event ? EVENT : shapeOf(from.cron).preset);
  const [time, setTime] = useState(shapeOf(from.cron).time);
  const set = (fields: Partial<Draft>) => setD((now) => ({ ...now, ...fields }));
  const fail = (e: Error) => notify(e.message);
  const cron = cronOf(preset, time, d.cron);
  const byEvent = preset === EVENT;
  const eventValues = useEventValues(byEvent ? eventOfDraft(state, d) : undefined);
  const sent = { ...d, cron: cron ?? '', event: byEvent ? d.event : '', pipeline_id: d.pipeline_id || null, agent_id: d.agent_id || null, project_id: project.id };
  const timed = byEvent ? !!d.connection && !!d.event : !!cron;
  const save = () => api('/commands/trigger.save', 'POST', sent).then(() => { notify(t.triggers.saved(d.name)); onDone?.(); }).catch(fail);
  const remove = async () => { if (from.id && await ask(t.triggers.removeConfirm(from.name), t.triggers.remove)) api('/commands/trigger.remove', 'POST', { id: from.id }).catch(fail); };
  const fire = () => { if (from.id) api<{ output: { started: number; problem: string } }>('/commands/trigger.fire', 'POST', { id: from.id }).then((r) => notify(r.output.problem || (byEvent ? t.triggers.checked(r.output.started) : t.triggers.fired(from.name)))).catch(fail); };
  const dirty = JSON.stringify({ ...d, cron, event: sent.event }) !== JSON.stringify(from);
  return (
    <FormCard
      name={d.name} onName={(name) => set({ name })} stored={!!from.id} removeLabel={t.triggers.remove} onRemove={() => { void remove(); }} onCancel={() => onDone?.()}
      canSave={dirty && !!d.name.trim() && !!d.title.trim() && timed} onSave={() => { void save(); }}
      beside={<Selector label={t.triggers.route} value={routeValue(d)} onChange={(v) => set(v ? { pipeline_id: '', agent_id: '', ...routeBody(v) } : { pipeline_id: '', agent_id: '' })} options={[{ value: '', label: t.triggers.routeAuto }, ...routeOptions(state, t)]} />}
      more={from.id && <Button size="sm" variant="secondary" label={byEvent ? t.triggers.checkNow : t.triggers.runNow} onClick={fire} />}
    >
      <div className="grid2">
        <Selector label={t.triggers.when} value={preset} onChange={(v) => { const next = PRESETS.find((p) => p === v); if (next) setPreset(next); }} options={PRESETS.map((p) => ({ value: p, label: t.triggers.presets[p] }))} />
        {preset === 'custom'
          ? <TextInput label={t.triggers.cron} description={t.triggers.cronHint} value={d.cron} onChange={(value) => set({ cron: value })} placeholder="0 9 * * 1-5" />
          : preset !== 'hourly' && !byEvent && <TextInput label={t.triggers.time} value={time} onChange={setTime} placeholder={DEFAULT_TIME} />}
      </div>
      {byEvent && <EventStart state={state} draft={d} set={set} />}
      <TaskTexts d={d} set={set} byEvent={byEvent} items={eventValues} />
      <StartState d={d} set={set} byEvent={byEvent} saved={saved} />
    </FormCard>
  );
}

addSettingsPart({ id: 'triggers', section: 'automation', component: TriggerSettings });
