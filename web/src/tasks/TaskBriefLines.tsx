import { useState, type KeyboardEvent as InputKey } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, BRIEF_FIELDS, briefOf, isEpic, type BriefField, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { fieldMark } from '../platform/drafts';
import { briefKey } from './briefKeys';

type Notify = (m: string) => void;
type Given = Partial<Record<BriefField, string>>;

const saveBrief = (task: Task, brief: Given, notify: Notify) => api(`/tasks/${task.id}`, 'PATCH', { brief }).catch((e: Error) => notify(e.message));

function LineInput({ field, value, onSave, onDone }: { field: BriefField; value: string; onSave: (text: string) => void; onDone: () => void }) {
  const words = useT().task.brief;
  const [text, setText] = useState(value);
  const save = () => { if (text.trim() !== value.trim()) onSave(text.trim()); onDone(); };
  const keyed = (e: InputKey<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); save(); }
    if (e.key === 'Escape') { e.stopPropagation(); onDone(); }
  };
  return <input className="brief-line-input" type="text" autoFocus value={text} aria-label={words[field]} placeholder={words.hints[field]} onChange={(e) => setText(e.target.value)} onKeyDown={keyed} onBlur={save} />;
}

function BriefLine({ field, value, onSave }: { field: BriefField; value: string; onSave: (text: string) => void }) {
  const words = useT().task.brief;
  const [editing, setEditing] = useState(false);
  return (
    <div className="brief-line">
      <dt>{words[field]}</dt>
      <dd>{editing ? <LineInput field={field} value={value} onSave={onSave} onDone={() => setEditing(false)} /> : <button type="button" className="brief-line-text" title={words.edit} onClick={() => setEditing(true)}><Text>{value}</Text></button>}</dd>
    </div>
  );
}

function BriefForm({ fields, onSave, onCancel }: { fields: BriefField[]; onSave: (brief: Given) => void; onCancel: () => void }) {
  const t = useT();
  const words = t.task.brief;
  const [values, setValues] = useState<Given>({});
  const filled = fields.filter((field) => values[field]?.trim());
  const save = () => onSave(Object.fromEntries(filled.map((field) => [field, values[field]?.trim() ?? ''])));
  return (
    <form className="brief-form" onSubmit={(e) => { e.preventDefault(); if (filled.length) save(); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}>
      {fields.map((field, n) => <TextInput key={field} label={words[field]} value={values[field] ?? ''} onChange={(next) => setValues({ ...values, [field]: next })} placeholder={words.hints[field]} hasAutoFocus={n === 0} />)}
      <div className="row end">
        <Button size="sm" variant="ghost" label={t.common.cancel} onClick={onCancel} />
        <Button size="sm" variant="primary" type="submit" label={t.common.save} isDisabled={!filled.length} />
      </div>
    </form>
  );
}

function TypedBrief({ typed }: { typed: Given }) {
  const words = useT().task.brief;
  const shown = BRIEF_FIELDS.filter((field) => typed[field] !== undefined);
  if (!shown.length) return null;
  return (
    <section className="brief-lines" aria-label={words.title}>
      <dl className="brief-lines-list">{shown.map((field) => <div key={field} className="brief-line" {...fieldMark(briefKey(field))}><dt>{words[field]}</dt><dd><span className="brief-line-text"><Text>{typed[field]}</Text></span></dd></div>)}</dl>
    </section>
  );
}

export function TaskBriefLines({ task, typed, notify }: { task: Task; typed?: Given | null; notify: Notify }) {
  const words = useT().task.brief;
  const [adding, setAdding] = useState(false);
  const brief = briefOf(task);
  if (isEpic(task)) return null;
  if (typed) return <TypedBrief typed={typed} />;
  const given = BRIEF_FIELDS.filter((field) => brief[field].trim());
  const missing = BRIEF_FIELDS.filter((field) => !brief[field].trim());
  const invite = given.length ? words.addMissing(missing.map((field) => words.named[field])) : words.add;
  return (
    <section className="brief-lines" aria-label={words.title} {...fieldMark('brief')}>
      {given.length > 0 && <dl className="brief-lines-list">{given.map((field) => <BriefLine key={`${field}:${brief[field]}`} field={field} value={brief[field]} onSave={(text) => void saveBrief(task, { [field]: text }, notify)} />)}</dl>}
      {missing.length > 0 && (adding
        ? <BriefForm fields={missing} onSave={(next) => { setAdding(false); void saveBrief(task, next, notify); }} onCancel={() => setAdding(false)} />
        : <button type="button" className="brief-invite" onClick={() => setAdding(true)}><span aria-hidden="true">+</span>{invite}</button>)}
    </section>
  );
}
