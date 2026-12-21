import { useCallback, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { command, type ProblemGroup, type State } from '../platform/api';
import { useT } from '../platform/i18n';
import { useQuery } from '@tanstack/react-query';
import { LIST, listQuery, useToldFailure } from '../platform/lists';

const TRAILING_STOP = /[.\s]+$/;
interface Props { problems: Problems; projectId: string; state: State; onOpen: (id: string) => void; notify: (m: string) => void }
interface CardProps { group: ProblemGroup; state: State; isFirst: boolean; busy: boolean; onOpen: (id: string) => void; onResolve: (key: string) => void; onProbe: (id: string) => void }

function SystemCard({ group, state, isFirst, busy, onOpen, onResolve, onProbe }: CardProps) {
  const t = useT();
  const line = group.lines[0];
  if (!line) return null;
  const titled = (id: string) => state.tasks.find((task) => task.id === id)?.title ?? id;
  return (
    <details className="ask-card problem-card" open={isFirst}>
      <summary className="ask-card-head">
        <Badge variant="red" label={t.problems.places.system} />
        <span className="ask-card-title"><Text weight="semibold" maxLines={2}>{group.title}</Text></span>
      </summary>
      <div className="ask-card-body">
        <Text>{t.problems.systemText(line.what.replace(TRAILING_STOP, ''))}</Text>
        <details className="problem-tasks">
          <summary><Text type="supporting" color="secondary">{t.problems.showTasks(line.tasks.length)}</Text></summary>
          <span className="improve-tasks">{line.tasks.map((id) => <button key={id} type="button" className="improve-task" onClick={() => onOpen(id)}>{titled(id)}</button>)}</span>
        </details>
        <footer className="ask-card-foot">
          <Button variant="secondary" size="sm" isDisabled={busy || !line.tasks.length} label={t.problems.tryOne} onClick={() => onProbe(line.ids[0] ?? '')} />
          <Button variant="primary" size="sm" isDisabled={busy} label={t.problems.fixed} onClick={() => onResolve(group.key)} />
        </footer>
      </div>
    </details>
  );
}

function GroupCard({ group, state, isFirst, busy, onOpen, onResolve, onProbe }: CardProps) {
  const t = useT();
  if (group.place === 'system') return <SystemCard group={group} state={state} isFirst={isFirst} busy={busy} onOpen={onOpen} onResolve={onResolve} onProbe={onProbe} />;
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

export interface Problems { groups: ProblemGroup[]; load: () => void }
const NO_PROBLEMS: ProblemGroup[] = [];

export function useProblems(projectId: string, signature: string, notify: (m: string) => void): Problems {
  const groups = useQuery(listQuery(LIST.problems, [projectId], () => command<ProblemGroup[]>('problem.list', { project_id: projectId }), signature));
  useToldFailure(groups.error, notify);
  const load = useCallback(() => { void groups.refetch(); }, [groups]);
  return { groups: groups.data ?? NO_PROBLEMS, load };
}

export function Problems({ problems, projectId, state, onOpen, notify }: Props) {
  const t = useT();
  const { groups, load } = problems;
  const [busy, setBusy] = useState(false);
  const resolve = (key: string) => {
    setBusy(true);
    command('problem.resolve', { project_id: projectId, group: key }).then(() => { notify(t.problems.resolved); load(); }).catch((e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  const probe = (id: string) => {
    setBusy(true);
    command('problem.probe', { id }).then(() => { notify(t.problems.tried); load(); }).catch((e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  if (!groups.length) return null;
  return (
    <section className="mine-part problems" aria-label={t.problems.title}>
      <header>
        <Text weight="semibold">{t.problems.title}</Text>
        <Text color="secondary" hasTabularNumbers>{groups.length}</Text>
      </header>
      <Text type="supporting" color="secondary">{t.problems.hint}</Text>
      {groups.map((group, i) => <GroupCard key={group.key} group={group} state={state} isFirst={i === 0} busy={busy} onOpen={onOpen} onResolve={resolve} onProbe={probe} />)}
    </section>
  );
}
