import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { SettingGroup, SettingRow } from '../platform/SettingRows';
import { api, command, type Project } from '../platform/api';
import { ask } from '../platform/confirm';
import { useT } from '../platform/i18n';
import { sizeText } from '../platform/units';
import { FIRST_COPY_DAYS, keepsCopies } from '../../../server/src/shapes/copies.shared';

const KEEP = 'keep';

const MAX_DAYS = 365;

interface TaskCopy { task_id: string; title: string; status: string; bytes: number; finished: boolean; uncommitted: boolean }
interface Copies { bytes: number; copies: TaskCopy[] }

export function TaskCopies({ project, notify }: { project: Project; notify: (m: string) => void }) {
  const t = useT();
  const words = t.copies;
  const [copies, setCopies] = useState<Copies | null>(null);
  const [stored, setStored] = useState(project.copy_days);
  const keep = keepsCopies(stored);
  const [days, setDays] = useState(keep ? FIRST_COPY_DAYS : stored ?? FIRST_COPY_DAYS);
  const [cleaning, setCleaning] = useState(false);
  const load = useCallback(() => { command<Copies>('project.copies', { project_id: project.id }).then(setCopies).catch(() => setCopies(null)); }, [project.id]);
  useEffect(load, [load]);
  const finished = copies?.copies.filter((one) => one.finished) ?? [];
  const kept = finished.filter((one) => one.uncommitted).length;
  const rule = (next: number | typeof KEEP) => api(`/projects/${project.id}`, 'PATCH', { copy_days: next })
    .then(() => { setStored(next === KEEP ? undefined : next); if (next !== KEEP) setDays(next); notify(next === KEEP ? words.keptNow : words.saved); })
    .catch((e: Error) => notify(e.message));
  const clean = async () => {
    if (!await ask(words.cleanConfirm(finished.length, kept), words.clean)) return;
    setCleaning(true);
    command<{ removed: number; bytes: number }>('project.copies_clean', { project_id: project.id })
      .then((done) => notify(words.cleaned(done.removed, sizeText(t.common.sizes, done.bytes))))
      .catch((e: Error) => notify(e.message))
      .finally(() => { setCleaning(false); load(); });
  };
  const used = !copies ? words.counting : copies.copies.length ? words.used(sizeText(t.common.sizes, copies.bytes), copies.copies.length, finished.length, kept) : words.none;
  return (
    <SettingGroup mark="copy_days" title={words.title} hint={words.hint}>
      {!keep && (
        <SettingRow label={words.days} hint={words.daysHint}>
          <div className="row wrap"><NumberInput label={words.days} isLabelHidden value={days} onChange={(v) => setDays(v ?? 0)} min={0} max={MAX_DAYS} isIntegerOnly hasNumberSteppers /><Button variant="secondary" size="sm" label={t.common.save} isDisabled={days === stored} onClick={() => { void rule(days); }} /><Button variant="ghost" size="sm" label={words.keep} onClick={() => { void rule(KEEP); }} /></div>
        </SettingRow>
      )}
      <SettingRow label={words.disk} hint={keep ? `${used} ${words.keptHint}` : used}>
        <div className="row wrap">{keep && <Button variant="secondary" size="sm" label={words.turnOn} onClick={() => { void rule(FIRST_COPY_DAYS); }} />}<Button variant="ghost" size="sm" label={words.clean} isDisabled={!finished.length || cleaning} onClick={() => { void clean(); }} /></div>
      </SettingRow>
    </SettingGroup>
  );
}
