import { useState, type KeyboardEvent as InputKey } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { api, BRIEF_FIELDS, briefOf, isEpic, type BriefField, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { fieldMark } from '../platform/drafts';

type Save = (field: BriefField, text: string) => void;

function BriefInput({ field, value, onSave, onDone }: { field: BriefField; value: string; onSave: Save; onDone: () => void }) {
  const words = useT().task.brief;
  const [text, setText] = useState(value);
  const save = () => { if (text.trim() !== value.trim()) onSave(field, text.trim()); onDone(); };
  const keyed = (e: InputKey<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); save(); }
    if (e.key === 'Escape') { e.stopPropagation(); onDone(); }
  };
  return <input className="brief-line-input" type="text" autoFocus value={text} aria-label={words[field]} placeholder={words.hints[field]} onChange={(e) => setText(e.target.value)} onKeyDown={keyed} onBlur={save} />;
}

function BriefLine({ field, value, onSave }: { field: BriefField; value: string; onSave: Save }) {
  const words = useT().task.brief;
  const [editing, setEditing] = useState(false);
  return (
    <div className="brief-line">
      <dt>{words[field]}</dt>
      <dd>{editing ? <BriefInput field={field} value={value} onSave={onSave} onDone={() => setEditing(false)} /> : <button type="button" className="brief-line-text" title={words.edit} onClick={() => setEditing(true)}><Text>{value}</Text></button>}</dd>
    </div>
  );
}

function AddBrief({ field, onSave }: { field: BriefField; onSave: Save }) {
  const words = useT().task.brief;
  const [open, setOpen] = useState(false);
  if (open) return <div className="brief-line"><dt>{words[field]}</dt><dd><BriefInput field={field} value="" onSave={onSave} onDone={() => setOpen(false)} /></dd></div>;
  return <button type="button" className="line-add" onClick={() => setOpen(true)}><span aria-hidden="true">+</span>{words[field]}</button>;
}

export function TaskBriefLines({ task, notify }: { task: Task; notify: (m: string) => void }) {
  const words = useT().task.brief;
  const brief = briefOf(task);
  if (isEpic(task)) return null;
  const save: Save = (field, text) => { api(`/tasks/${task.id}`, 'PATCH', { brief: { [field]: text } }).catch((e: Error) => notify(e.message)); };
  const given = BRIEF_FIELDS.filter((field) => brief[field].trim());
  const missing = BRIEF_FIELDS.filter((field) => !brief[field].trim());
  return (
    <section className="brief-lines" aria-label={words.title} {...fieldMark('brief')}>
      {given.length > 0 && <dl className="brief-lines-list">{given.map((field) => <BriefLine key={`${field}:${brief[field]}`} field={field} value={brief[field]} onSave={save} />)}</dl>}
      {missing.length > 0 && <div className="brief-lines-add">{missing.map((field) => <AddBrief key={field} field={field} onSave={save} />)}</div>}
    </section>
  );
}
