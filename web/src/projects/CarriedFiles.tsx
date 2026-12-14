import { SettingGroup } from '../platform/SettingRows';
import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { TextArea } from '@astryxdesign/core/TextArea';
import { api, type Project } from '../platform/api';
import { useT } from '../platform/i18n';

const ROWS = 3;
const kept = (project: Project): string[] => { try { const read: unknown = JSON.parse(project.carried || '[]'); return Array.isArray(read) ? read.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } };
const lines = (text: string) => [...new Set(text.split('\n').map((x) => x.trim()).filter(Boolean))];

export function CarriedFiles({ project, notify }: { project: Project; notify: (m: string) => void }) {
  const t = useT();
  const stored = kept(project).join('\n');
  const [paths, setPaths] = useState(stored);
  const save = () => api(`/projects/${project.id}`, 'PATCH', { carried: lines(paths) }).then(() => notify(t.carried.saved)).catch((e: Error) => notify(e.message));
  return (
    <SettingGroup title={t.carried.title} hint={t.carried.hint}>
      <div className="set-free set-stack">
        <TextArea label={t.carried.title} isLabelHidden isOptional rows={ROWS} value={paths} onChange={(v) => setPaths(v ?? '')} placeholder={'.env\nconfig/local.json'} />
        <div className="row"><Button variant="secondary" size="sm" label={t.common.save} isDisabled={lines(paths).join('\n') === stored} onClick={() => { void save(); }} /></div>
      </div>
    </SettingGroup>
  );
}
