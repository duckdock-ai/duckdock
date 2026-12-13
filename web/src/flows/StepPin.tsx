import { useEffect, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { outcomesOf } from '../../../server/src/shapes/outcomes.shared';
import { MAX_PIN_NOTE_CHARS } from '../../../server/src/shapes/trial.shared';
import { command, stepType, type StepPin as Pin } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { outcomeText, type StageNode } from './Flow';
import type { FlowEditor } from './useFlowEditor';

const JSON_INDENT = 2;
const OUTPUT_ROWS = 5;
interface Pass { run_id: string; task_title: string; outcome: string | null; note: string; output: unknown; ended: number | null }
const shownJson = (value: unknown) => (value === null || value === undefined ? '' : JSON.stringify(value, null, JSON_INDENT));
function parsed(text: string): { ok: true; value: unknown } | { ok: false } {
  if (!text.trim()) return { ok: true, value: null };
  try { return { ok: true, value: JSON.parse(text) }; } catch { return { ok: false }; }
}

function Pinned({ pin, source, onUnpin }: { pin: Pin; source: string; onUnpin: () => void }) {
  const t = useT();
  return (
    <div className="pin-card">
      <div className="row">
        <Badge variant="purple" icon={<NavIcon name="pin" />} label={outcomeText(t, pin.outcome)} />
        <Text type="supporting" color="secondary" maxLines={1}>{pin.from ? t.pin.fromRun(source) : t.pin.written}</Text>
        <span className="spacer" />
        <Button size="sm" variant="ghost" label={t.pin.unpin} onClick={onUnpin} />
      </div>
      {pin.note && <p className="trial-note">{pin.note}</p>}
      {shownJson(pin.output) && <pre>{shownJson(pin.output)}</pre>}
    </div>
  );
}

function Written({ step, onPin }: { step: StageNode; onPin: (body: { outcome: string; note: string; output: unknown }) => void }) {
  const t = useT();
  const outcomes = outcomesOf(stepType(step.data.kind)?.outcomes, step.data);
  const [outcome, setOutcome] = useState(outcomes[0]?.id ?? '');
  const [note, setNote] = useState('');
  const [output, setOutput] = useState('');
  const [open, setOpen] = useState(false);
  const read = parsed(output);
  return (
    <details className="pin-write" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{t.pin.write}</summary>
      <Selector size="sm" label={t.pin.outcome} value={outcome} options={outcomes.map((o) => ({ value: o.id, label: outcomeText(t, o.id) }))} onChange={(v) => setOutcome(v ?? '')} />
      <TextInput size="sm" label={t.pin.note} value={note} onChange={(v) => setNote(v.slice(0, MAX_PIN_NOTE_CHARS))} />
      <TextArea label={t.pin.output} rows={OUTPUT_ROWS} value={output} hasSpellCheck={false} onChange={setOutput} {...(read.ok ? {} : { status: { type: 'error' as const, message: t.pin.outputBad } })} />
      <Button size="sm" variant="secondary" label={t.pin.save} isDisabled={!outcome || !read.ok} onClick={() => { if (read.ok) { onPin({ outcome, note, output: read.value }); setOpen(false); } }} />
    </details>
  );
}

export function StepPin({ step, editor, notify }: { step: StageNode; editor: FlowEditor; notify: (m: string) => void }) {
  const t = useT();
  const saved = !!editor.id && !!editor.saved?.stages.some((s) => s.id === step.id);
  const pin = editor.saved?.pins?.[step.id];
  const [passes, setPasses] = useState<Pass[] | null>(null);
  useEffect(() => {
    if (!saved || !editor.id) return;
    command<Pass[]>('pipeline.step_outputs', { id: editor.id, step: step.id }).then(setPasses).catch((e: Error) => notify(e.message));
  }, [saved, editor.id, step.id, notify]);
  const pinWith = (body: object) => { if (editor.id) command('pipeline.pin', { id: editor.id, step: step.id, ...body }).catch((e: Error) => notify(e.message)); };
  return (
    <section className="ndv-section pin-section">
      <h3 className="ndv-section-title">{t.pin.title}</h3>
      <Text type="supporting" color="secondary">{t.pin.about}</Text>
      {!saved && <Text type="supporting">{t.pin.saveFirst}</Text>}
      {saved && (pin ? <Pinned pin={pin} source={passes?.find((pass) => pass.run_id === pin.from)?.task_title ?? t.trial.title} onUnpin={() => { if (editor.id) command('pipeline.unpin', { id: editor.id, step: step.id }).catch((e: Error) => notify(e.message)); }} /> : <Text type="supporting" color="secondary">{t.pin.none}</Text>)}
      {saved && (
        <>
          <Text type="label" color="secondary">{t.pin.fromRuns}</Text>
          {passes && !passes.length && <Text type="supporting" color="secondary">{t.pin.noRuns}</Text>}
          {passes && passes.length > 0 && (
            <ul className="pin-passes">
              {passes.map((pass) => (
                <li key={pass.run_id}>
                  <span className="grow"><b>{pass.task_title}</b><small>{pass.outcome ? outcomeText(t, pass.outcome) : ''}{pass.note ? ` · ${pass.note}` : ''}</small></span>
                  <Button size="sm" variant="ghost" label={t.pin.pin} isDisabled={pin?.from === pass.run_id} onClick={() => pinWith({ from: pass.run_id })} />
                </li>
              ))}
            </ul>
          )}
          <Written key={step.id} step={step} onPin={pinWith} />
        </>
      )}
    </section>
  );
}
