import { SettingGroup } from '../platform/SettingRows';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, type Project, type TaskProcess } from '../platform/api';
import { ChangedMeanwhile, useFollowedDraft } from '../platform/FollowedDraft';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { filledCommands, sameCommands, type NamedCommand } from './commandList';


export function namedCommands(project: Pick<Project, 'commands'>): NamedCommand[] {
  try {
    const read: unknown = JSON.parse(project.commands || '[]');
    return Array.isArray(read) ? read.filter((x): x is NamedCommand => typeof x === 'object' && x !== null && typeof (x as NamedCommand).name === 'string' && typeof (x as NamedCommand).command === 'string') : [];
  } catch { return []; }
}


interface RunProps { project: Project; command: NamedCommand; live: TaskProcess | undefined; notify: (m: string) => void }
function RunCommand({ project, command, live, notify }: RunProps) {
  const t = useT();
  const failed = (e: Error) => notify(e.message);
  if (live?.state === 'running') return <Button size="sm" variant="secondary" label={t.statusLine.stop} onClick={() => { api(`/processes/${live.id}/stop`, 'POST').catch(failed); }} />;
  if (live) return <Button size="sm" variant="secondary" label={t.statusLine.stopping} isDisabled onClick={() => undefined} />;
  return <Button size="sm" variant="secondary" label={t.commands.start} onClick={() => { api(`/projects/${project.id}/commands/run`, 'POST', { name: command.name }).catch(failed); }} />;
}

export function NamedCommandSettings({ project, processes, notify }: { project: Project; processes: TaskProcess[]; notify: (m: string) => void }) {
  const t = useT();
  const stored = namedCommands(project);
  const { draft: list, dirty, incoming, edit, take } = useFollowedDraft(stored, sameCommands);
  const change = (i: number, patch: Partial<NamedCommand>) => edit(list.map((c, at) => (at === i ? { ...c, ...patch } : c)));
  const save = () => api(`/projects/${project.id}`, 'PATCH', { commands: filledCommands(list) }).then(() => notify(t.commands.saved)).catch((e: Error) => notify(e.message));
  const savedAs = (c: NamedCommand) => stored.find((one) => one.name === c.name.trim() && one.command === c.command.trim());
  const liveOf = (name: string) => processes.find((p) => p.project_id === project.id && !p.task_id && p.name === name && p.state !== 'ended');
  return (
    <SettingGroup title={t.commands.title} hint={t.commands.hint}>
      <div className="set-free set-stack">
        {incoming && <ChangedMeanwhile now={filledCommands(incoming).map((c) => c.name).join(', ')} onTake={take} onKeep={() => { void save(); }} />}
        {list.map((c, i) => {
          const saved = savedAs(c);
          const live = saved ? liveOf(saved.name) : undefined;
          return (
            <div key={i} className="named-command">
              <TextInput label={t.commands.name} isLabelHidden value={c.name} onChange={(name) => change(i, { name })} placeholder="dev" />
              <TextInput label={t.commands.line} isLabelHidden value={c.command} onChange={(command) => change(i, { command })} placeholder="bun run dev" />
              <span className="named-command-run">{saved && <RunCommand project={project} command={saved} live={live} notify={notify} />}</span>
              <button type="button" className="icon-btn" aria-label={t.commands.remove(c.name)} title={t.commands.remove(c.name)} onClick={() => edit(list.filter((_, at) => at !== i))}><NavIcon name="trash" /></button>
              {live?.url && <a className="named-command-url" href={live.url} target="_blank" rel="noreferrer">{t.commands.runningAt(live.url)}</a>}
            </div>
          );
        })}
        <div className="row">
          <Button size="sm" label={t.commands.add} onClick={() => edit([...list, { name: '', command: '' }])} />
          {!incoming && <Button variant="secondary" size="sm" label={t.common.save} isDisabled={!dirty} onClick={() => { void save(); }} />}
        </div>
      </div>
    </SettingGroup>
  );
}
