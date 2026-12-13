import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { api, elapsed, type Project, type TaskProcess } from '../platform/api';
import { useT } from '../platform/i18n';
import { namedCommands } from '../projects/NamedCommands';

const OUTPUT_EVERY_MS = 2000;
interface Printed { text: string }

function Output({ id }: { id: string }) {
  const t = useT();
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    const read = () => { api<Printed>(`/processes/${id}/log`).then((d) => setText(d.text)).catch(() => setText('')); };
    read();
    const timer = setInterval(read, OUTPUT_EVERY_MS);
    return () => clearInterval(timer);
  }, [id]);
  return <pre>{text === null ? '' : text || t.commands.silent}</pre>;
}

interface Props { project: Project; processes: TaskProcess[]; now: number; notify: (m: string) => void; onEdit: () => void }

export function ProjectCommands({ project, processes, now, notify, onEdit }: Props) {
  const t = useT();
  const [shown, setShown] = useState('');
  const failed = (e: Error) => notify(e.message);
  const commands = namedCommands(project);
  const start = (name: string) => { api(`/projects/${project.id}/commands/run`, 'POST', { name }).catch(failed); };
  return (
    <>
      {commands.length === 0 && <Text type="supporting" color="secondary">{t.commands.none}</Text>}
      {commands.map((c) => {
        const live = processes.find((p) => !p.task_id && p.name === c.name);
        return (
          <div key={c.name} className="run-row">
            <b>{c.name}{live?.url && <> · <a href={live.url} target="_blank" rel="noreferrer">{live.url}</a></>}</b>
            {live && <small>{live.state === 'stopping' ? t.statusLine.stopping : elapsed(live.started, now, t)}</small>}
            <code>{c.command}</code>
            {live && shown === live.id && <Output id={live.id} />}
            <div className="row end">
              {live && <Button size="sm" variant="ghost" label={shown === live.id ? t.commands.hideOutput : t.commands.output} onClick={() => setShown(shown === live.id ? '' : live.id)} />}
              {live?.state === 'running' && <Button size="sm" label={t.statusLine.stop} onClick={() => { api(`/processes/${live.id}/stop`, 'POST').catch(failed); }} />}
              {!live && <Button size="sm" variant="primary" label={t.commands.start} onClick={() => start(c.name)} />}
            </div>
          </div>
        );
      })}
      <div className="row"><Button size="sm" variant="ghost" label={t.commands.edit} onClick={onEdit} /></div>
    </>
  );
}
