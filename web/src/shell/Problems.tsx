import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { command, type ProblemGroup, type State } from '../platform/api';
import { useT } from '../platform/i18n';

interface Props { projectId: string; state: State; onOpen: (id: string) => void; notify: (m: string) => void }
interface CardProps { group: ProblemGroup; state: State; isFirst: boolean; busy: boolean; onOpen: (id: string) => void; onResolve: (key: string) => void }

function GroupCard({ group, state, isFirst, busy, onOpen, onResolve }: CardProps) {
  const t = useT();
  const titled = (id: string) => state.tasks.find((task) => task.id === id)?.title ?? id;
  const times = group.lines.reduce((sum, line) => sum + line.times, 0);
  return (
    <details className="ask-card problem-card" open={isFirst}>
      <summary className="ask-card-head">
        <Badge variant={group.place === 'task' ? 'blue' : 'orange'} label={t.problems.places[group.place]} />
        <span className="ask-card-title"><Text weight="semibold" maxLines={2}>{group.title}</Text></span>
        <span className="ask-card-gist"><Text type="supporting" color="secondary" maxLines={1}>{t.problems.count(group.lines.length, times)}</Text></span>
      </summary>
      <div className="ask-card-body">
        <ul className="improve-evidence">
          {group.lines.map((line) => (
            <li key={line.ids[0] ?? line.what}>
              <span className="improve-signal"><Text weight="semibold">{line.what}</Text>{line.times > 1 && <Text color="secondary" hasTabularNumbers>{t.improve.times(line.times)}</Text>}</span>
              {line.seen && <code className="problem-seen">{line.seen}</code>}
              <Text type="supporting" color="secondary">{t.problems.by(line.agents.join(', '), new Date(line.last).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</Text>
              {group.place === 'environment' && line.tasks.length > 0 && (
                <span className="improve-tasks">{line.tasks.map((id) => <button key={id} type="button" className="improve-task" onClick={() => onOpen(id)}>{titled(id)}</button>)}</span>
              )}
            </li>
          ))}
        </ul>
        <footer className="ask-card-foot">
          {group.task_id && <Button variant="secondary" size="sm" label={t.problems.openTask} onClick={() => onOpen(group.task_id ?? '')} />}
          <Button variant="primary" size="sm" isDisabled={busy} label={t.problems.resolve} onClick={() => onResolve(group.key)} />
        </footer>
      </div>
    </details>
  );
}

export function Problems({ projectId, state, onOpen, notify }: Props) {
  const t = useT();
  const [groups, setGroups] = useState<ProblemGroup[]>([]);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { command<ProblemGroup[]>('problem.list', { project_id: projectId }).then(setGroups).catch((e: Error) => notify(e.message)); }, [projectId, notify]);
  useEffect(load, [load, state]);
  const resolve = (key: string) => {
    setBusy(true);
    command('problem.resolve', { project_id: projectId, group: key }).then(() => { notify(t.problems.resolved); load(); }).catch((e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  if (!groups.length) return null;
  return (
    <section className="mine-part problems" aria-label={t.problems.title}>
      <header>
        <Text weight="semibold">{t.problems.title}</Text>
        <Text color="secondary" hasTabularNumbers>{groups.length}</Text>
      </header>
      <Text type="supporting" color="secondary">{t.problems.hint}</Text>
      {groups.map((group, i) => <GroupCard key={group.key} group={group} state={state} isFirst={i === 0} busy={busy} onOpen={onOpen} onResolve={resolve} />)}
    </section>
  );
}
