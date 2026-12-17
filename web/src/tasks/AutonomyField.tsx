import { Tooltip } from '@astryxdesign/core/Tooltip';
import { autonomousBy } from '../../../server/src/shapes/autonomy.shared';
import type { State, Task } from '../platform/api';
import { command } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { PickField } from '../platform/PickList';
import type { Act } from './taskActions';

const INHERIT = 'inherit';
type Shown = 'inherit' | 'supervised' | 'autonomous';

export function AutonomyField({ task, state, act }: { task: Task; state: State; act: Act }) {
  const t = useT();
  const epic = task.parent_id ? state.tasks.find((x) => x.id === task.parent_id) : undefined;
  const fromEpic: Shown = epic?.autonomy || 'supervised';
  const value: Shown = task.autonomy || (epic ? INHERIT : 'supervised');
  const options = [
    ...(epic ? [{ value: INHERIT, label: t.task.autonomyAsEpic(t.task.autonomyNames[fromEpic]) }] : []),
    { value: 'supervised', label: t.task.autonomyNames.supervised, hint: t.task.autonomyHints.supervised },
    { value: 'autonomous', label: t.task.autonomyNames.autonomous, hint: t.task.autonomyHints.autonomous },
  ];
  return (
    <div className="prop"><dt>{t.task.propAutonomy}</dt>
      <dd>
        <PickField label={t.task.propAutonomy} hint={t.task.autonomyHint} placeholder={t.task.autonomyNames.supervised} value={value} options={options}
          onPick={(v) => act(command('task.set_autonomy', { id: task.id, autonomy: v }))} />
      </dd>
    </div>
  );
}

export function AutonomyMark({ task, tasks }: { task: Task; tasks: Task[] }) {
  const t = useT();
  const epicOf = (id: string) => tasks.find((one) => one.id === id);
  const by = autonomousBy(task, epicOf);
  if (!by) return null;
  const label = by === 'task' ? t.task.autonomyMark.task : t.task.autonomyMark.epic(epicOf(task.parent_id ?? '')?.title ?? '');
  return (
    <Tooltip content={label} placement="above" hasHoverIndication={false}>
      <span className="autonomy-mark" role="img" aria-label={label}><NavIcon name="autonomous" /></span>
    </Tooltip>
  );
}
