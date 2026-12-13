import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { describedEvent, type State } from '../platform/api';
import { useT } from '../platform/i18n';
import { ACTION_INPUT, refOf, wordsIn, type ServiceEvent } from '../../../server/src/services/services.shared';
import { eventPlace } from '../../../server/src/shapes/stepValues.shared';
import { FieldsForm, offeredOptions } from './ActionFields';
import type { ValueItems } from './StepValues';

export interface EventDraft { connection: string; event: string; inputs: Record<string, string> }
const serviceOfConnection = (state: State, connection: string) => state.service_connections.find((c) => c.name === connection)?.service;
export const eventOfDraft = (state: State, d: EventDraft): ServiceEvent | undefined => describedEvent(serviceOfConnection(state, d.connection), d.event);

export function useEventValues(event: ServiceEvent | undefined): ValueItems {
  const t = useT();
  return (onPick) => [{ type: 'section', title: t.triggers.eventValues, id: 'event', items: (event?.outputs ?? []).map((output) => ({ label: wordsIn(output.words, t.lang), description: eventPlace(output.path), onClick: () => onPick(eventPlace(output.path)) })) }];
}

export function EventStart({ state, draft, set }: { state: State; draft: EventDraft; set: (fields: Partial<EventDraft>) => void }) {
  const t = useT();
  const eventsOf = (id: string | undefined) => offeredOptions<ServiceEvent>(id, t.lang, (part) => part.surface?.events ?? []);
  const able = state.service_connections.filter((c) => eventsOf(c.service).length > 0);
  const service = serviceOfConnection(state, draft.connection);
  const events = eventsOf(service);
  const event = describedEvent(service, draft.event);
  const settings = { connection: draft.connection, ...Object.fromEntries(Object.entries(draft.inputs).map(([id, value]) => [`${ACTION_INPUT}${id}`, value])) };
  if (!able.length) return <Text type="supporting" color="secondary">{t.triggers.noEventConnections}</Text>;
  return (
    <>
      <div className="grid2">
        <Selector label={t.triggers.connection} value={draft.connection || undefined} placeholder={t.triggers.pickConnection} options={able.map((c) => ({ value: c.name, label: c.name }))} onChange={(v) => set({ connection: v ?? '', event: '', inputs: {} })} />
        <Selector label={t.triggers.event} value={event ? draft.event : undefined} placeholder={t.triggers.pickEvent} isDisabled={!events.length} options={events} onChange={(v) => set({ event: v ?? '', inputs: {} })} />
      </div>
      {event && <FieldsForm plain fields={event.fields} service={service} product={refOf(draft.event).product} data={{ settings }} put={(id, value) => set({ inputs: { ...draft.inputs, [id]: value } })} />}
    </>
  );
}
