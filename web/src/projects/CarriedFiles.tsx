import { SettingGroup } from '../platform/SettingRows';
import { Button } from '@astryxdesign/core/Button';
import { TextArea } from '@astryxdesign/core/TextArea';
import { api, type Project } from '../platform/api';
import { ChangedMeanwhile, useFollowedDraft } from '../platform/FollowedDraft';
import { useT } from '../platform/i18n';

const ROWS = 3;
const kept = (project: Project): string[] => { try { const read: unknown = JSON.parse(project.carried || '[]'); return Array.isArray(read) ? read.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } };
const lines = (text: string) => [...new Set(text.split('\n').map((x) => x.trim()).filter(Boolean))];
const sameLines = (a: string, b: string) => lines(a).join('\n') === lines(b).join('\n');

export function CarriedFiles({ project, notify }: { project: Project; notify: (m: string) => void }) {
  const t = useT();
  const stored = kept(project).join('\n');
  const { draft: paths, dirty, incoming, edit, take } = useFollowedDraft(stored, sameLines);
  const save = () => api(`/projects/${project.id}`, 'PATCH', { carried: lines(paths) }).then(() => notify(t.carried.saved)).catch((e: Error) => notify(e.message));
  return (
    <SettingGroup title={t.carried.title} hint={t.carried.hint}>
      <div className="set-free set-stack">
        {incoming !== null && <ChangedMeanwhile now={lines(incoming).join(', ')} onTake={take} onKeep={() => { void save(); }} />}
        <TextArea label={t.carried.title} isLabelHidden isOptional rows={ROWS} value={paths} onChange={(v) => edit(v ?? '')} placeholder={'.env\nconfig/local.json'} />
        {incoming === null && <div className="row"><Button variant="secondary" size="sm" label={t.common.save} isDisabled={!dirty} onClick={() => { void save(); }} /></div>}
      </div>
    </SettingGroup>
  );
}
