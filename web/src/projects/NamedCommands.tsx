import { SettingGroup } from '../platform/SettingRows';
import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, type Project } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';

export interface NamedCommand { name: string; command: string }

export function namedCommands(project: Pick<Project, 'commands'>): NamedCommand[] {
  try {
    const read: unknown = JSON.parse(project.commands || '[]');
    return Array.isArray(read) ? read.filter((x): x is NamedCommand => typeof x === 'object' && x !== null && typeof (x as NamedCommand).name === 'string' && typeof (x as NamedCommand).command === 'string') : [];
  } catch { return []; }
}

const filled = (list: NamedCommand[]) => list.map((c) => ({ name: c.name.trim(), command: c.command.trim() })).filter((c) => c.name && c.command);

export function NamedCommandSettings({ project, notify }: { project: Project; notify: (m: string) => void }) {
  const t = useT();
  const stored = namedCommands(project);
  const [list, setList] = useState<NamedCommand[]>(stored);
  const change = (i: number, patch: Partial<NamedCommand>) => setList(list.map((c, at) => (at === i ? { ...c, ...patch } : c)));
  const save = () => api(`/projects/${project.id}`, 'PATCH', { commands: filled(list) }).then(() => notify(t.commands.saved)).catch((e: Error) => notify(e.message));
  return (
    <SettingGroup title={t.commands.title} hint={t.commands.hint}>
      <div className="set-free set-stack">
        {list.map((c, i) => (
          <div key={i} className="named-command">
            <TextInput label={t.commands.name} isLabelHidden value={c.name} onChange={(name) => change(i, { name })} placeholder="dev" />
            <TextInput label={t.commands.line} isLabelHidden value={c.command} onChange={(command) => change(i, { command })} placeholder="bun run dev" />
            <button type="button" className="icon-btn" aria-label={t.commands.remove(c.name)} title={t.commands.remove(c.name)} onClick={() => setList(list.filter((_, at) => at !== i))}><NavIcon name="trash" /></button>
          </div>
        ))}
        <div className="row">
          <Button size="sm" label={t.commands.add} onClick={() => setList([...list, { name: '', command: '' }])} />
          <Button variant="secondary" size="sm" label={t.common.save} isDisabled={JSON.stringify(filled(list)) === JSON.stringify(stored)} onClick={() => { void save(); }} />
        </div>
      </div>
    </SettingGroup>
  );
}
