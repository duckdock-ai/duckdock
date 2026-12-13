import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { FIELD_KINDS, schemaOf, type Field, type FieldKind } from '../../../server/src/platform/fields.shared';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { fieldsOf, SchemaForm, startingValues, type FieldValues } from '../platform/SchemaForm';

const CHOICE_KINDS: FieldKind[] = ['choice', 'choices'];
const FILE_KINDS: FieldKind[] = ['file', 'files'];
const isKind = (value: string): value is FieldKind => FIELD_KINDS.some((kind) => kind === value);
const slug = (title: string) => title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

function idFor(title: string, taken: string[], at: number): string {
  const base = slug(title) || `field_${at + 1}`;
  let id = base;
  for (let n = 2; taken.includes(id); n += 1) id = `${base}_${n}`;
  return id;
}

interface RowProps { field: Field; at: number; count: number; onChange: (field: Field) => void; onMove: (by: number) => void; onRemove: () => void }
function FieldRow({ field, at, count, onChange, onMove, onRemove }: RowProps) {
  const t = useT();
  const set = (patch: Partial<Field>) => onChange({ ...field, ...patch });
  return (
    <div className="form-field-row">
      <div className="form-field-main">
        <TextInput label={t.startForm.fieldTitle} value={field.title} onChange={(title) => set({ title })} />
        <Selector label={t.startForm.kind} options={FIELD_KINDS.map((kind) => ({ value: kind, label: t.startForm.kinds[kind] }))} value={field.kind} onChange={(kind) => { if (kind && isKind(kind)) set({ kind }); }} />
      </div>
      <TextInput label={t.startForm.hint} value={field.description} onChange={(description) => set({ description })} />
      {CHOICE_KINDS.includes(field.kind) && (
        <TextInput label={t.startForm.choices} description={t.startForm.choicesHint} value={field.choices.map((choice) => choice.value).join(', ')} onChange={(text) => set({ choices: text.split(',').map((one) => one.trim()).filter(Boolean).map((value) => ({ value, label: value })) })} />
      )}
      {FILE_KINDS.includes(field.kind) && <TextInput label={t.startForm.accept} description={t.startForm.acceptHint} value={field.accept ?? ''} onChange={(accept) => onChange({ ...field, ...(accept ? { accept } : { accept: undefined }) })} />}
      <div className="form-field-foot">
        <Switch label={t.startForm.required} value={field.required} onChange={(required) => set({ required })} />
        <Text type="supporting" color="secondary">{`{{task.inputs.${field.id}}}`}</Text>
        <span className="form-field-tools">
          <button type="button" className="icon-btn tip" aria-label={t.startForm.up} disabled={at === 0} onClick={() => onMove(-1)}><NavIcon name="up" /></button>
          <button type="button" className="icon-btn tip" aria-label={t.startForm.down} disabled={at === count - 1} onClick={() => onMove(1)}><NavIcon name="down" /></button>
          <button type="button" className="icon-btn tip" aria-label={t.startForm.remove} onClick={onRemove}><NavIcon name="trash" /></button>
        </span>
      </div>
    </div>
  );
}

interface EditorProps { form: Record<string, unknown> | null; projectId: string; onSave: (form: Record<string, unknown> | null) => void; onClose: () => void; notify: (m: string) => void; title?: string; about?: string }
export function StartFormEditor({ form, projectId, onSave, onClose, notify, title, about }: EditorProps) {
  const t = useT();
  const [fields, setFields] = useState<Field[]>(() => fieldsOf(form, t.lang));
  const [preview, setPreview] = useState<FieldValues | null>(null);
  const [kept] = useState(() => new Set(fieldsOf(form, t.lang).map((field) => field.id)));
  const schema = schemaOf(fields);
  const change = (next: Field[]) => { setFields(next); setPreview(null); };
  const update = (at: number, field: Field) => change(fields.map((one, i) => (i === at ? { ...field, id: field.title === one.title || kept.has(one.id) ? one.id : idFor(field.title, fields.filter((_, j) => j !== at).map((x) => x.id), at) } : one)));
  const move = (at: number, by: number) => { const next = [...fields]; const [taken] = next.splice(at, 1); if (taken) next.splice(at + by, 0, taken); change(next); };
  const add = () => change([...fields, { id: idFor(t.startForm.newField, fields.map((x) => x.id), fields.length), kind: 'text', title: t.startForm.newField, description: '', required: false, choices: [] }]);
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={1040} maxHeight="90dvh" padding={4}>
      <DialogHeader title={title ?? t.form.startForm} subtitle={about ?? t.startForm.about} onOpenChange={onClose} />
      <div className="start-form-editor">
        <div className="start-form-fields">
          {!fields.length && <div className="start-form-empty"><Text color="secondary">{t.startForm.empty}</Text></div>}
          {fields.map((field, at) => <FieldRow key={at} field={field} at={at} count={fields.length} onChange={(next) => update(at, next)} onMove={(by) => move(at, by)} onRemove={() => change(fields.filter((_, i) => i !== at))} />)}
          <div className="row"><Button label={t.startForm.add} onClick={add} /></div>
        </div>
        <aside className="start-form-preview">
          <Text type="label">{t.startForm.preview}</Text>
          {schema ? <SchemaForm schema={schema} values={preview ?? startingValues(fields)} onChange={setPreview} projectId={projectId} notify={notify} isPreview /> : <Text type="supporting" color="secondary">{t.startForm.noPreview}</Text>}
        </aside>
      </div>
      <div className="row end">
        <Button variant="ghost" label={t.common.cancel} onClick={onClose} />
        <Button variant="primary" label={t.common.save} onClick={() => { onSave(schema); onClose(); }} />
      </div>
    </Dialog>
  );
}

const formOf = (stored: string): Record<string, unknown> | null => { try { const parsed: unknown = JSON.parse(stored || 'null'); return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? Object.fromEntries(Object.entries(parsed)) : null; } catch { return null; } };

interface SettingProps { label: string; about?: string | undefined; form: Record<string, unknown> | null; projectId: string; onSave: (form: Record<string, unknown> | null) => void; notify: (m: string) => void }
export function FormSetting({ label, about, form, projectId, onSave, notify }: SettingProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className="setting-line">
      <span><Text type="label">{label}</Text><Text type="supporting" color="secondary">{t.startForm.summary(fieldsOf(form, t.lang).length)}</Text></span>
      <Button size="sm" label={t.startForm.setUp} onClick={() => setOpen(true)} />
      {open && <StartFormEditor form={form} projectId={projectId} title={label} about={about} notify={notify} onClose={() => setOpen(false)} onSave={onSave} />}
    </div>
  );
}

export function DecisionFormField({ label, about, value, projectId, onChange }: { label: string; about?: string | undefined; value: string; projectId: string; onChange: (value: string) => void }) {
  const t = useT();
  return <FormSetting label={label} about={about ?? t.startForm.decisionAbout} form={formOf(value)} projectId={projectId} notify={() => undefined} onSave={(next) => onChange(next ? JSON.stringify(next) : '')} />;
}

export { formOf };
export const formSummary = (stored: string, summary: (n: number) => string, language: string) => summary(fieldsOf(formOf(stored), language).length);
