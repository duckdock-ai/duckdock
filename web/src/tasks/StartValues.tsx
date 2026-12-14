import { useEffect, useState } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { api, type State, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { fieldsOf, type Field } from '../platform/SchemaForm';
import { StatusMark } from '../platform/StatusMark';
import { showTask } from '../platform/route';

interface Kept { id: string; name: string; mime: string; bytes: number }
const valuesOf = (task: Task): Record<string, unknown> => { try { const parsed: unknown = JSON.parse(task.inputs || '{}'); return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? Object.fromEntries(Object.entries(parsed)) : {}; } catch { return {}; } };

function KeptFile({ projectId, id }: { projectId: string; id: string }) {
  const [file, setFile] = useState<Kept | null>(null);
  useEffect(() => { api<{ output: Kept }>('/commands/file.info', 'POST', { project_id: projectId, id }).then((r) => setFile(r.output), () => setFile(null)); }, [projectId, id]);
  return <a className="start-value-file" href={`/api/projects/${projectId}/files/${id}`} target="_blank" rel="noreferrer"><NavIcon name="file" />{file?.name ?? id}</a>;
}

function Shown({ task, field, value }: { task: Task; field: Field; value: unknown }) {
  const t = useT();
  if (field.kind === 'file' || field.kind === 'files') return <span className="start-value-files">{(Array.isArray(value) ? value : [value]).filter((id): id is string => typeof id === 'string').map((id) => <KeptFile key={id} projectId={task.project_id} id={id} />)}</span>;
  if (typeof value === 'boolean') return <Text>{value ? t.form.yes : t.form.no}</Text>;
  return <Text>{Array.isArray(value) ? value.join(', ') : String(value)}</Text>;
}

export function StartValues({ task, state }: { task: Task; state: State }) {
  const t = useT();
  const values = valuesOf(task);
  const form = state.pipelines.find((p) => p.id === task.pipeline_id)?.start_form ?? null;
  const fields = fieldsOf(form, t.lang).filter((field) => values[field.id] !== undefined && values[field.id] !== '');
  if (!fields.length) return null;
  return (
    <section>
      <h3>{t.form.startForm}</h3>
      <dl className="start-values">
        {fields.map((field) => <div key={field.id}><dt>{field.title}</dt><dd><Shown task={task} field={field} value={values[field.id]} /></dd></div>)}
      </dl>
    </section>
  );
}

function TaskLink({ task }: { task: Task }) {
  const t = useT();
  return <button type="button" className="call-link" onClick={() => showTask(task.project_id, task.id)}><StatusMark status={task.status} label={t.status[task.status].title} /><span>{task.title}</span></button>;
}

export function CallLinks({ task, state }: { task: Task; state: State }) {
  const t = useT();
  const caller = task.called_by ? state.tasks.find((one) => one.id === task.called_by) : undefined;
  const called = state.tasks.filter((one) => one.called_by === task.id);
  if (!caller && !called.length) return null;
  return (
    <>
      {caller && <section><h3>{task.pipeline_id ? t.call.calledBy : t.call.answerFor}</h3><TaskLink task={caller} /></section>}
      {called.length > 0 && <section><h3>{t.call.called}</h3><div className="call-links">{called.map((one) => <TaskLink key={one.id} task={one} />)}</div></section>}
    </>
  );
}
