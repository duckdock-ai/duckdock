import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { SettingGroup, SettingRow } from '../platform/SettingRows';
import { api, command, type Project } from '../platform/api';
import { ask } from '../platform/confirm';
import { useT } from '../platform/i18n';
import { sizeText } from '../platform/units';

const MAX_DAYS = 365;
const DEFAULT_DAYS = 1;

interface TaskCopy { task_id: string; title: string; status: string; bytes: number; finished: boolean; uncommitted: boolean }
interface Copies { bytes: number; copies: TaskCopy[] }

export function TaskCopies({ project, notify }: { project: Project; notify: (m: string) => void }) {
  const t = useT();
  const words = t.copies;
  const [copies, setCopies] = useState<Copies | null>(null);
  const [days, setDays] = useState(project.copy_days ?? DEFAULT_DAYS);
  const [cleaning, setCleaning] = useState(false);
  const load = useCallback(() => { command<Copies>('project.copies', { project_id: project.id }).then(setCopies).catch(() => setCopies(null)); }, [project.id]);
  useEffect(load, [load]);
  const finished = copies?.copies.filter((one) => one.finished) ?? [];
  const kept = finished.filter((one) => one.uncommitted).length;
  const save = () => api(`/projects/${project.id}`, 'PATCH', { copy_days: days }).then(() => notify(words.saved)).catch((e: Error) => notify(e.message));
  const clean = async () => {
    if (!await ask(words.cleanConfirm(finished.length, kept), words.clean)) return;
    setCleaning(true);
    command<{ removed: number; bytes: number }>('project.copies_clean', { project_id: project.id })
      .then((done) => notify(words.cleaned(done.removed, sizeText(done.bytes))))
      .catch((e: Error) => notify(e.message))
      .finally(() => { setCleaning(false); load(); });
  };
  const used = !copies ? words.counting : copies.copies.length ? words.used(sizeText(copies.bytes), copies.copies.length, finished.length, kept) : words.none;
  return (
    <SettingGroup mark="copy_days" title={words.title} hint={words.hint}>
      <SettingRow label={words.days} hint={words.daysHint}>
        <div className="row"><NumberInput label={words.days} isLabelHidden value={days} onChange={(v) => setDays(v ?? 0)} min={0} max={MAX_DAYS} isIntegerOnly hasNumberSteppers /><Button variant="secondary" size="sm" label={t.common.save} isDisabled={days === (project.copy_days ?? DEFAULT_DAYS)} onClick={() => { void save(); }} /></div>
      </SettingRow>
      <SettingRow label={words.disk} hint={used}>
        <Button variant="ghost" size="sm" label={words.clean} isDisabled={!finished.length || cleaning} onClick={() => { void clean(); }} />
      </SettingRow>
    </SettingGroup>
  );
}
