import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { api, reportOf, type Task } from '../platform/api';
import { useT } from '../platform/i18n';

type Choice = 'continue' | 'return' | 'stop';
const NOTE_ROWS = 3;

export function DenialAsk({ task }: { task: Task }) {
  const t = useT();
  const [busy, setBusy] = useState<Choice | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  if (task.status !== 'review' || !reportOf(task).held?.denials?.length) return null;
  const choose = (choice: Choice) => {
    setBusy(choice);
    setError('');
    api('/commands/task.denied', 'POST', { id: task.id, choice, ...(choice === 'return' ? { note } : {}) }).catch((e: Error) => setError(e.message)).finally(() => setBusy(null));
  };
  return (
    <div className="host-ask" role="group" aria-label={t.task.denials}>
      <TextArea label={t.task.denialNote} rows={NOTE_ROWS} isOptional placeholder={t.task.denialNoteHint} value={note} onChange={(v) => setNote(v ?? '')} />
      <div className="host-ask-actions">
        <Button size="sm" variant="primary" label={t.task.denialContinue} isLoading={busy === 'continue'} isDisabled={busy !== null} onClick={() => choose('continue')} />
        <Button size="sm" variant="secondary" label={t.task.denialReturn} isLoading={busy === 'return'} isDisabled={busy !== null || !note.trim()} onClick={() => choose('return')} />
        <Button size="sm" variant="ghost" label={t.task.denialStop} isLoading={busy === 'stop'} isDisabled={busy !== null} onClick={() => choose('stop')} />
      </div>
      {error && <Text type="supporting"><span className="form-error">{error}</span></Text>}
    </div>
  );
}
