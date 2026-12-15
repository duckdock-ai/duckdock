import { useState } from 'react';
import { DateInput } from '@astryxdesign/core/DateInput';
import { FileInput } from '@astryxdesign/core/FileInput';
import { MultiSelector } from '@astryxdesign/core/MultiSelector';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { fieldsOf, isShown, type Field, type FieldValues, type StoredFile } from '../../../server/src/platform/fields.shared';
import { currentDict, useT } from './i18n';
import { MAX_INPUT_FILE_BYTES, MAX_INPUT_FILE_MIB, TOO_LARGE_STATUS } from '../../../server/src/fields/uploads.shared';
import { REQUEST_HEADER } from './api';

export { fieldsOf, isShown, startingValues, type Field, type FieldValues } from '../../../server/src/platform/fields.shared';

const SIGNED_OUT = 401;
export async function uploadFile(projectId: string, file: File): Promise<StoredFile> {
  const tooLarge = () => new Error(currentDict().form.fileTooLarge(file.name, MAX_INPUT_FILE_MIB));
  if (file.size > MAX_INPUT_FILE_BYTES) throw tooLarge();
  const body = new FormData();
  body.append('file', file);
  const res = await fetch(`/api/projects/${projectId}/files`, { method: 'POST', headers: { [REQUEST_HEADER]: '1' }, body });
  if (res.status === TOO_LARGE_STATUS) throw tooLarge();
  const data: unknown = await res.json().catch(() => ({}));
  if (res.status === SIGNED_OUT) window.dispatchEvent(new Event('duckdock-signin'));
  const answer = typeof data === 'object' && data !== null ? data : {};
  if (!res.ok) throw new Error('error' in answer && typeof answer.error === 'string' ? answer.error : String(res.status));
  if ('id' in answer && typeof answer.id === 'string') return { id: answer.id, name: file.name, mime: file.type, bytes: file.size };
  throw new Error(String(res.status));
}

const isEmpty = (value: unknown) => value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
export const missingOf = (fields: Field[], values: FieldValues): Field | undefined => fields.find((field) => field.required && isShown(field, values) && isEmpty(values[field.id]));

interface FileProps { field: Field; projectId: string; value: unknown; onChange: (value: unknown) => void; notify: (m: string) => void; isPreview: boolean }
function FileField({ field, projectId, value, onChange, notify, isPreview }: FileProps) {
  const t = useT();
  const many = field.kind === 'files';
  const [chosen, setChosen] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const pick = (files: File | File[] | null) => {
    const list = files === null ? [] : Array.isArray(files) ? files : [files];
    setChosen(list);
    if (!list.length || isPreview) { onChange(many ? [] : undefined); return; }
    setBusy(true);
    Promise.all(list.map((file) => uploadFile(projectId, file)))
      .then((stored) => onChange(many ? stored.map((one) => one.id) : stored[0]?.id))
      .catch((e: Error) => { notify(e.message); setChosen([]); onChange(many ? [] : undefined); })
      .finally(() => setBusy(false));
  };
  const has = many ? Array.isArray(value) && value.length > 0 : typeof value === 'string';
  return (
    <FileInput
      label={field.title} description={field.description || undefined} isRequired={field.required} isMultiple={many}
      value={many ? chosen : chosen[0] ?? null} onChange={pick} {...(field.accept ? { accept: field.accept } : {})}
      {...(busy ? { status: { type: 'warning' as const, message: t.form.uploading } } : has ? { status: { type: 'success' as const, message: t.form.uploaded } } : {})}
    />
  );
}

type IsoDate = `${number}${number}${number}${number}-${number}${number}-${number}${number}`;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isIsoDate = (value: unknown): value is IsoDate => typeof value === 'string' && ISO_DATE.test(value);
const isoDate = (value: unknown): IsoDate | undefined => (isIsoDate(value) ? value : undefined);

interface FieldProps { field: Field; value: unknown; onChange: (value: unknown) => void }
function PlainField({ field, value, onChange }: FieldProps) {
  const common = { label: field.title, description: field.description || undefined, isRequired: field.required };
  const options = field.choices.map((choice) => ({ value: choice.value, label: choice.label }));
  switch (field.kind) {
    case 'secret': return <TextInput {...common} type="password" value={typeof value === 'string' ? value : ''} onChange={(next) => onChange(next)} />;
    case 'long': return <TextArea {...common} value={typeof value === 'string' ? value : ''} onChange={(next) => onChange(next)} />;
    case 'number': case 'integer': return <NumberInput {...common} value={typeof value === 'number' ? value : null} min={field.min ?? null} max={field.max ?? null} onChange={(next) => onChange(field.kind === 'integer' ? Math.round(next) : next)} />;
    case 'boolean': return <Switch label={field.title} description={field.description || undefined} value={value === true} onChange={(next) => onChange(next)} />;
    case 'choice': return <Selector {...common} options={options} value={typeof value === 'string' ? value : ''} onChange={(next) => onChange(next ?? undefined)} />;
    case 'choices': return <MultiSelector {...common} options={options} value={Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []} onChange={(next) => onChange(next)} />;
    case 'date': return <DateInput {...common} value={isoDate(value)} onChange={(next) => onChange(next ?? undefined)} />;
    default: return <TextInput {...common} value={typeof value === 'string' ? value : ''} onChange={(next) => onChange(next)} />;
  }
}

interface FormProps { schema: unknown; values: FieldValues; onChange: (values: FieldValues) => void; projectId: string; notify: (m: string) => void; isPreview?: boolean }
export function SchemaForm({ schema, values, onChange, projectId, notify, isPreview = false }: FormProps) {
  const t = useT();
  const fields = fieldsOf(schema, t.lang);
  const set = (id: string, value: unknown) => onChange({ ...values, [id]: value });
  return (
    <div className="schema-form">
      {fields.filter((field) => isShown(field, values)).map((field) => (field.kind === 'file' || field.kind === 'files'
        ? <FileField key={field.id} field={field} projectId={projectId} value={values[field.id]} onChange={(value) => set(field.id, value)} notify={notify} isPreview={isPreview} />
        : <PlainField key={field.id} field={field} value={values[field.id]} onChange={(value) => set(field.id, value)} />))}
    </div>
  );
}
