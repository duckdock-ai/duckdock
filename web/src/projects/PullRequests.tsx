import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { useCallback, useEffect, useState } from 'react';
import { PULL_FILTERS, type PullFilter, type PullList, type PullShown, type PullSyncShown, type PullWaiting } from '../../../server/src/shapes/pulls.shared';
import { command, type Project, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { agoText, PullFacts, PullStateIcon, useAgo } from '../platform/PullRow';
import { PullSetup, usePullSetup, type ConnectGithub } from './PullSetup';
import { SnoozeMenu } from '../platform/snoozes';

export const PULLS_CHANGED = 'duckdock-pulls';
const isFilter = (value: string): value is PullFilter => PULL_FILTERS.some((one) => one === value);

export function usePullList(projectId: string, filter: PullFilter): { list: PullList | null; reload: () => void } {
  const [list, setList] = useState<PullList | null>(null);
  const reload = useCallback(() => { command<PullList>('pull.list', { project_id: projectId, filter }).then(setList).catch(() => setList({ pulls: [], syncs: [], logins: [] })); }, [projectId, filter]);
  useEffect(() => {
    reload();
    window.addEventListener(PULLS_CHANGED, reload);
    return () => window.removeEventListener(PULLS_CHANGED, reload);
  }, [reload]);
  return { list, reload };
}

function SyncLine({ syncs, busy, onRefresh }: { syncs: PullSyncShown[]; busy: boolean; onRefresh: () => void }) {
  const t = useT();
  const clock = (at: number) => new Date(at).toLocaleTimeString(t.time.locale, { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="pulls-sync">
      {syncs.map((sync) => (
        <span key={sync.repo} className="pulls-sync-repo">
          {sync.problem && <StatusDot variant={sync.limited_until ? 'warning' : 'error'} label={sync.problem} />}
          <Text type="supporting" color="secondary">{sync.repo} · {sync.limited_until ? t.pulls.limited(clock(sync.limited_until)) : sync.problem || (sync.polled ? t.pulls.synced(clock(sync.polled)) : t.pulls.notYet)}</Text>
        </span>
      ))}
      <span className="spacer" />
      <Button size="sm" variant="ghost" label={t.pulls.refresh} isDisabled={busy} onClick={onRefresh} />
    </div>
  );
}

type Take = { how: 'pull.review_with_agent' | 'pull.finish' | 'pull.watch'; watch?: boolean };
interface ItemProps { pull: PullShown; tasks: Task[]; busy: boolean; onTake: (pull: PullShown, take: Take) => void; onOpenTask: (id: string) => void }
const FINISH_MENU_WIDTH = 320;
function PullItem({ pull, tasks, busy, onTake, onOpenTask }: ItemProps) {
  const t = useT();
  const now = useAgo();
  const task = pull.task_id ? tasks.find((one) => one.id === pull.task_id) : undefined;
  const locked = pull.fork && !pull.can_modify;
  const live = pull.state === 'open' || pull.state === 'draft';
  return (
    <li className="pull-item" aria-label={t.pulls.rowAria(pull.repo, pull.number, pull.title)}>
      <PullStateIcon pull={pull} />
      <span className="pull-main">
        <span className="pull-head">
          <a className="pull-title" href={pull.url} target="_blank" rel="noreferrer"><Text weight="semibold" maxLines={2} wordBreak="break-word">{pull.title}</Text></a>
          {pull.labels.map((label) => <Badge key={label} label={label} />)}
        </span>
        <span className="pull-line">
          <Text type="supporting" color="secondary">{[t.pulls.opened(pull.number, pull.author, agoText(pull.host_created, now, t)), pull.fork ? t.pulls.fork : '', t.pulls.updated(agoText(pull.host_updated, now, t))].filter(Boolean).join(' · ')}</Text>
        </span>
        <PullFacts pull={pull} />
      </span>
      <span className="pull-acts">
        {task && <button type="button" className="link pull-task" onClick={() => onOpenTask(task.id)}><Text type="supporting" maxLines={1}>{t.pulls.task}: {task.title}</Text></button>}
        {!pull.task_id && live && (
          <>
            <Button size="sm" variant="secondary" label={t.pulls.reviewWithAgent} tooltip={t.pulls.reviewWithAgentHint} isDisabled={busy} onClick={() => onTake(pull, { how: 'pull.review_with_agent' })} />
            <DropdownMenu
              button={{ label: t.pulls.finishHow, variant: 'secondary', size: 'sm', isDisabled: busy || locked, tooltip: locked ? t.pulls.forkLocked : undefined }} alignment="end" menuWidth={FINISH_MENU_WIDTH}
              items={[
                { label: t.pulls.finish, description: t.pulls.finishHint, onClick: () => onTake(pull, { how: 'pull.finish' }) },
                { label: t.pulls.finishAndWatch, description: t.pulls.finishAndWatchHint, onClick: () => onTake(pull, { how: 'pull.finish', watch: true }) },
                { label: t.pulls.watch, description: t.pulls.watchHint, onClick: () => onTake(pull, { how: 'pull.watch' }) },
              ]}
            />
          </>
        )}
        <a className="icon-btn" href={pull.url} target="_blank" rel="noreferrer" aria-label={t.pulls.openOnHost} title={t.pulls.openOnHost}><NavIcon name="link" /></a>
      </span>
    </li>
  );
}

interface Props { project: Project; tasks: Task[]; connect: ConnectGithub; onOpenTask: (id: string) => void; notify: (text: string, act?: () => void) => void }
export function PullRequests({ project, tasks, connect, onOpenTask, notify }: Props) {
  const t = useT();
  const [filter, setFilter] = useState<PullFilter>('open');
  const { list, reload } = usePullList(project.id, filter);
  const { setup, reload: reloadSetup } = usePullSetup(project.id, list?.syncs.map((sync) => sync.repo).join() ?? '');
  const needs = setup && setup.steps.length > 0 ? setup : null;
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(() => { setBusy(true); command('pull.sync', { project_id: project.id }).then(reload).catch((e: Error) => notify(e.message)).finally(() => setBusy(false)); }, [project.id, reload, notify]);
  useEffect(() => { command('pull.sync', { project_id: project.id }).then(reload, reload); }, [project.id, reload]);
  const take = (pull: PullShown, { how, watch }: Take) => {
    setBusy(true);
    command<Task>(how, { project_id: project.id, id: pull.id, ...(watch ? { watch } : {}) })
      .then((task) => { notify(t.pulls.started(task.title), () => onOpenTask(task.id)); reload(); })
      .catch((e: Error) => notify(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <main className="pulls">
      <header className="pulls-top">
        <Text size="xl" weight="semibold">{t.pulls.tab}</Text>
      </header>
      {list && list.syncs.length > 0 && <SyncLine syncs={list.syncs} busy={busy} onRefresh={refresh} />}
      {needs && <PullSetup setup={needs} projectId={project.id} connect={connect} onChanged={() => { reloadSetup(); reload(); }} notify={notify} />}
      {!needs && list && list.syncs.length > 0 && <TabList value={filter} onChange={(value) => { if (isFilter(value)) setFilter(value); }} hasDivider size="sm" aria-label={t.pulls.filterAria}>
        {PULL_FILTERS.map((one) => <Tab key={one} value={one} label={t.pulls.filters[one]} />)}
      </TabList>}
      {!needs && list && !list.syncs.length && <Text color="secondary">{t.pulls.noRepos}</Text>}
      {!needs && list && list.syncs.length > 0 && !list.pulls.length && <Text color="secondary">{t.pulls.empty[filter]}</Text>}
      {list && list.pulls.length > 0 && (
        <ul className="pull-list">
          {list.pulls.map((pull) => <PullItem key={pull.id} pull={pull} tasks={tasks} busy={busy} onTake={take} onOpenTask={onOpenTask} />)}
        </ul>
      )}
    </main>
  );
}

export function usePullWaits(projectId: string): PullWaiting[] {
  const [waits, setWaits] = useState<PullWaiting[]>([]);
  useEffect(() => {
    const load = () => { command<PullWaiting[]>('pull.waiting', { project_id: projectId }).then(setWaits).catch(() => setWaits([])); };
    load();
    window.addEventListener(PULLS_CHANGED, load);
    return () => window.removeEventListener(PULLS_CHANGED, load);
  }, [projectId]);
  return waits;
}

const WAIT_TONES = { review_requested: 'blue', checks_failed: 'red', watch_handed: 'orange', ready_to_merge: 'green' } as const;
export function PullsWaiting({ projectId, waits, onOpenTask, notify }: { projectId: string; waits: PullWaiting[]; onOpenTask: (id: string) => void; notify: (text: string, act?: () => void) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  if (!waits.length) return null;
  const act = (call: Promise<unknown>) => { setBusy(true); call.catch((e: Error) => notify(e.message)).finally(() => setBusy(false)); };
  const review = (pull: PullShown) => act(command<Task>('pull.review_with_agent', { project_id: projectId, id: pull.id }).then((task) => notify(t.pulls.started(task.title), () => onOpenTask(task.id))));
  return (
    <section className="mine-part" aria-label={t.pulls.forMe}>
      <header><Text weight="semibold">{t.pulls.forMe}</Text><Text color="secondary" hasTabularNumbers>{waits.length}</Text></header>
      <ul className="pull-list in-mine">
        {waits.map(({ kind, pull, text }) => (
          <li key={`${kind}${pull.id}`} className="pull-item" aria-label={t.pulls.rowAria(pull.repo, pull.number, pull.title)}>
            <PullStateIcon pull={pull} />
            <span className="pull-main">
              <span className="pull-head">
                <Badge variant={WAIT_TONES[kind]} label={t.pulls.waits[kind]} />
                <a className="pull-title" href={pull.url} target="_blank" rel="noreferrer"><Text weight="semibold" maxLines={1}>{pull.title}</Text></a>
              </span>
              <span className="pull-line"><Text type="supporting" color="secondary" hasTabularNumbers>{pull.repo}#{pull.number} · {pull.author}</Text></span>
              <PullFacts pull={pull} />
              {text && <Text type="supporting" className="pull-handed" wordBreak="break-word">{text}</Text>}
            </span>
            <span className="pull-acts">
              {pull.task_id && <Button size="sm" variant="secondary" label={t.pulls.openTask} onClick={() => onOpenTask(pull.task_id ?? '')} />}
              {!pull.task_id && kind === 'review_requested' && <Button size="sm" variant="secondary" label={t.pulls.reviewWithAgent} tooltip={t.pulls.reviewWithAgentHint} isDisabled={busy} onClick={() => review(pull)} />}
              <SnoozeMenu target={{ kind: 'pull', id: pull.id, wait: kind }} notify={notify} />
              {kind === 'watch_handed' && <Button size="sm" variant="ghost" label={t.pulls.watchGiveBack} tooltip={t.pulls.watchGiveBackHint} isDisabled={busy} onClick={() => act(command('pull.watch_give_back', { task_id: pull.task_id ?? '' }))} />}
              {(kind === 'checks_failed' || kind === 'ready_to_merge') && <Button size="sm" variant="ghost" label={t.pulls.seen} isDisabled={busy} onClick={() => act(command('pull.seen', { id: pull.id }))} />}
              <a className="icon-btn" href={pull.url} target="_blank" rel="noreferrer" aria-label={t.pulls.openOnHost} title={t.pulls.openOnHost}><NavIcon name="link" /></a>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
