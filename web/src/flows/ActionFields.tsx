import { useEffect, useState } from 'react';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ParamField } from './ParamField';
import { ResourceLocator, THIS_PROJECT, useLocated } from './ResourceLocator';
import type { ManyKind, ResourceKind } from './paramKinds';
import { ManyControl } from './ManyField';
import { ACTION_INPUT, refOf, refTo, wordsIn, type ActionField, type ServiceAction, type Worded } from '../../../server/src/services/services.shared';
import { api, serviceOfRef, describedAction, partsOf, surfaceFor, type Part, type State } from '../platform/api';
import { useT } from '../platform/i18n';
import type { StageData } from './Flow';

const TEXT_ROWS = 5;
type Settings = Pick<StageData, 'settings'>;
interface Option { value: string; label: string }
type Loaded = { key: string; options: Option[]; needs: string; failed: string };

export const serviceOf = (data: Settings, state: State) => serviceOfRef(state.service_connections, data.settings?.connection);
const inputOf = (data: Settings, id: string) => data.settings?.[`${ACTION_INPUT}${id}`] ?? '';

interface OptionsAsked { connection: string; product: string | undefined; list: string; values: Record<string, string> }
function useOptions(asked: OptionsAsked): Loaded | null {
  const key = JSON.stringify(asked);
  const [held, setHeld] = useState({ key, asked });
  if (held.key !== key) setHeld({ key, asked });
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    let alive = true;
    api<{ output: { options: Option[]; needs: string } }>('/commands/service.options', 'POST', held.asked)
      .then((r) => { if (alive) setLoaded({ key: held.key, ...r.output, failed: '' }); })
      .catch((e: Error) => { if (alive) setLoaded({ key: held.key, options: [], needs: '', failed: e.message }); });
    return () => { alive = false; };
  }, [held]);
  return loaded?.key === key ? loaded : null;
}

interface FieldProps { field: ActionField; value: string; put: (value: string) => void }
interface Worded2 { label: string; hint: string | undefined; example: string | undefined }
export type FieldWords = (field: ActionField) => Worded2;
export function serviceWords(language: 'en' | 'ru'): FieldWords {
  return (field) => { const words = wordsIn(field.words, language); return { label: words?.label ?? field.id, hint: words?.hint, example: words?.example }; };
}

function PlainField({ field, value, put, words }: FieldProps & { words: Worded2 }) {
  const shared = { label: words.label, description: words.hint, placeholder: words.example, value, isOptional: !field.required, onChange: put };
  return field.long ? <TextArea {...shared} rows={TEXT_ROWS} /> : <TextInput {...shared} />;
}

function typedControl(field: ActionField, words: Worded2) {
  return ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (field.long
    ? <TextArea label={words.label} isLabelHidden rows={TEXT_ROWS} placeholder={words.example} value={value} onChange={onChange} />
    : <TextInput label={words.label} isLabelHidden placeholder={words.example} value={value} onChange={onChange} />);
}

function ChoiceControl({ field, words, value, onChange }: { field: ActionField; words: Worded2; value: string; onChange: (value: string) => void }) {
  const t = useT();
  const options = (field.choices ?? []).map((choice) => ({ value: choice.value, label: wordsIn(choice.words, t.lang) }));
  return <Selector label={words.label} isLabelHidden hasClear value={value || null} options={options} onChange={(v) => onChange(v ?? '')} />;
}

interface Named { id: string; name: Worded<string>; group?: Worded<string> }
interface Section { type: 'section'; title: string; options: Option[] }
const TITLE_JOIN = ' · ';
function partOptions<T extends Named>(part: Part, items: T[], language: 'en' | 'ru'): (Option | Section)[] {
  const option = (one: T) => ({ value: refTo(part.product, one.id), label: wordsIn(one.name, language) });
  const groups = [...new Set(items.flatMap((one) => (one.group ? [wordsIn(one.group, language)] : [])))];
  const loose = items.filter((one) => !one.group).map(option);
  const grouped = groups.map((group): Section => ({ type: 'section', title: [part.name, group].filter(Boolean).join(TITLE_JOIN), options: items.filter((one) => one.group && wordsIn(one.group, language) === group).map(option) }));
  if (!part.name || !loose.length) return [...loose, ...grouped];
  return [{ type: 'section', title: part.name, options: loose }, ...grouped];
}
export const offeredOptions = <T extends Named>(service: string | undefined, language: 'en' | 'ru', pick: (part: Part) => T[]) => partsOf(service).flatMap((part) => partOptions(part, pick(part), language));

type LabelOf = (fieldId: string) => string;
interface ListProps { field: ActionField; list: string; service: string | undefined; product: string | undefined; data: Settings; put: (value: string) => void; labelOf: LabelOf; words: Worded2 }
function ListField({ field, list, service, product, data, put, labelOf, words }: ListProps) {
  const t = useT();
  const value = inputOf(data, field.id);
  const needs = surfaceFor(service, product)?.lists?.find((one) => one.id === list)?.needs ?? [];
  const loaded = useOptions({ connection: data.settings?.connection ?? '', product, list, values: Object.fromEntries(needs.map((id) => [id, inputOf(data, id)])) });
  const waitsFor = loaded?.needs ? labelOf(loaded.needs) : '';
  const hint = waitsFor ? t.steps.pickFirst(waitsFor) : words.hint;
  const failed = loaded?.failed ? t.steps.listUnavailable : undefined;
  return (
    <ParamField label={words.label} hint={hint} required={field.required} value={value} onChange={put}
      fixed={({ value: shown, onChange }) => <ResourceLocator label={words.label} options={loaded ? loaded.options : null} value={shown} onChange={onChange} failed={failed} />} />
  );
}

interface LocatedProps { field: ActionField; kind: ResourceKind; words: Worded2; value: string; put: (value: string) => void; state: State; projectId: string | undefined }
function LocatedField({ field, kind, words, value, put, state, projectId }: LocatedProps) {
  const options = useLocated(kind, state, projectId);
  const unset = kind === 'project' && !value;
  useEffect(() => { if (unset) put(THIS_PROJECT); }, [unset, put]);
  return (
    <ParamField label={words.label} hint={words.hint} required={field.required} value={value} onChange={put} fixedHolds={(text) => kind === 'project' && text === THIS_PROJECT}
      fixed={({ value: shown, onChange }) => <ResourceLocator label={words.label} kind={kind} options={options} value={shown} onChange={onChange} />} />
  );
}

interface FormProps { fields: ActionField[]; service: string | undefined; product: string | undefined; data: Settings; put: (fieldId: string, value: string) => void; plain?: boolean; words?: FieldWords | undefined; kindOf?: ((fieldId: string) => ResourceKind | undefined) | undefined; manyOf?: ((fieldId: string) => ManyKind | undefined) | undefined; state?: State | undefined; projectId?: string | undefined }
function FormField({ field, form }: { field: ActionField; form: FormProps & { labelOf: LabelOf; words: FieldWords } }) {
  const { service, product, data, put, plain, kindOf, manyOf, state, projectId, labelOf } = form;
  const words = form.words(field);
  const value = inputOf(data, field.id);
  const change = (v: string) => put(field.id, v);
  if (plain) return <PlainField field={field} value={value} put={change} words={words} />;
  const kind = kindOf?.(field.id);
  if (kind && state) return <LocatedField field={field} kind={kind} words={words} value={value} put={change} state={state} projectId={projectId} />;
  const many = manyOf?.(field.id);
  if (many && state) return <ParamField label={words.label} hint={words.hint} required={field.required} value={value} onChange={change} long fixed={({ value: shown, onChange }) => <ManyControl kind={many} label={words.label} value={shown} onChange={onChange} projectId={projectId} state={state} />} />;
  if (field.list) return <ListField field={field} list={field.list} service={service} product={product} data={data} put={change} labelOf={labelOf} words={words} />;
  const control = field.choices ? ({ value: shown, onChange }: { value: string; onChange: (value: string) => void }) => <ChoiceControl field={field} words={words} value={shown} onChange={onChange} /> : typedControl(field, words);
  return <ParamField label={words.label} hint={words.hint} required={field.required} value={value} onChange={change} long={field.long} placeholder={words.example} fixed={control} />;
}

export function FieldsForm(props: FormProps) {
  const t = useT();
  const words = props.words ?? serviceWords(t.lang);
  const labelOf: LabelOf = (id) => { const found = props.fields.find((one) => one.id === id); return found ? words(found).label : id; };
  return <>{props.fields.map((field) => <FormField key={`${props.data.settings?.connection}:${field.id}`} field={field} form={{ ...props, labelOf, words }} />)}</>;
}

interface ActionProps { shared: { label: string; description: string | undefined; value: string }; data: Settings; set: (f: Settings) => void; state: State }
export function ActionPick({ shared, data, set, state }: ActionProps) {
  const t = useT();
  const service = serviceOf(data, state);
  const options = offeredOptions<ServiceAction>(service, t.lang, (part) => part.surface?.actions ?? []);
  const action = describedAction(service, shared.value);
  const put = (key: string, value: string) => set({ settings: { ...data.settings, [key]: value } });
  return (
    <>
      <Selector {...shared} value={action ? shared.value : undefined} placeholder={service && !options.length ? t.steps.noActions : t.steps.pickAction} options={options} onChange={(v) => put('action', v ?? '')} />
      {action && <FieldsForm fields={action.fields} service={service} product={refOf(shared.value).product} data={data} put={(id, v) => put(`${ACTION_INPUT}${id}`, v)} state={state} />}
      {action && <Text type="supporting" color="secondary">{t.steps.actionPlaces}</Text>}
    </>
  );
}
