import { useEffect, useState } from 'react';
import { PERMISSION_TEMPLATES } from '../../../server/src/shapes/permissionTemplates.shared';
import { ASKS_CHANGED, command, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { PickField } from '../platform/PickList';
import type { Act } from './taskActions';

const ABOVE = 'above';
interface Presets { project: string; agent: string; task: string }

function usePresets(task: Task): Presets | null {
  const [presets, setPresets] = useState<Presets | null>(null);
  useEffect(() => {
    const load = () => { command<Presets>('permission.presets', { project_id: task.project_id, task_id: task.id, ...(task.agent_id ? { agent_id: task.agent_id } : {}) }).then(setPresets).catch(() => setPresets(null)); };
    load();
    window.addEventListener(ASKS_CHANGED, load);
    return () => window.removeEventListener(ASKS_CHANGED, load);
  }, [task.id, task.project_id, task.agent_id]);
  return presets;
}

export function AccessField({ task, act }: { task: Task; act: Act }) {
  const t = useT();
  const presets = usePresets(task);
  if (!presets) return null;
  const name = (preset: string) => t.permissions.templates[preset] ?? preset;
  const above = presets.agent ? t.task.accessAsAgent(name(presets.agent)) : t.task.accessAsProject(name(presets.project));
  const options = [{ value: ABOVE, label: above }, ...PERMISSION_TEMPLATES.map((preset) => ({ value: preset, label: name(preset), hint: t.task.accessHints[preset] }))];
  const pick = (value: string) => act(command('permission.template_apply', { project_id: task.project_id, task_id: task.id, template: value === ABOVE ? '' : value }));
  return (
    <div className="prop"><dt>{t.task.propAccess}</dt>
      <dd>
        <PickField label={t.task.propAccess} hint={t.task.accessHint} placeholder={above} value={presets.task || ABOVE} options={options} onPick={pick} />
      </dd>
    </div>
  );
}
