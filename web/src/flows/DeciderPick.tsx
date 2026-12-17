import { Selector } from '@astryxdesign/core/Selector';
import { useDeciderNames } from '../platform/deciderNames';
import { useT } from '../platform/i18n';

interface Props { shared: { label: string; description: string | undefined; value: string }; onChange: (value: string | null | undefined) => void }
const ANYONE = '';

export function DeciderPick({ shared, onChange }: Props) {
  const t = useT();
  const listed = useDeciderNames();
  const options = [
    { value: ANYONE, label: t.steps.decider.anyone },
    ...listed.roles.map((role) => ({ value: `role:${role.id}`, label: t.steps.decider.role(role.name || t.people.roles[role.id] || role.id) })),
    ...listed.people.filter((person) => !person.disabled).map((person) => ({ value: `person:${person.id}`, label: t.steps.decider.person(person.name) })),
  ];
  return <Selector {...shared} value={shared.value || ANYONE} options={options} onChange={(value) => onChange(value || '')} />;
}
