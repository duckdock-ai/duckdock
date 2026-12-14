import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import type { WatchShown } from '../../../server/src/shapes/pullWatch.shared';
import { command, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import type { Act } from './taskActions';

export function useWatchText(): (watch: WatchShown) => string {
  const t = useT();
  return (watch) => (watch.ended
    ? t.pulls.watchEnded[watch.ended_why] ?? ''
    : [t.pulls.watching(watch.number), t.pulls.watchChecks[watch.checks] ?? '', t.pulls.watchThreads(watch.threads_open), watch.conflicting ? t.pulls.watchConflict : ''].filter(Boolean).join(' · '));
}

export function WatchCardLine({ watch }: { watch: WatchShown }) {
  const text = useWatchText()(watch);
  return <div className="card-meta card-watch"><Text type="supporting" color={watch.ended ? 'secondary' : watch.handed.length ? 'accent' : 'primary'} hasTabularNumbers maxLines={1}>{text}</Text></div>;
}

export function WatchFact({ task, watch, act }: { task: Task; watch: WatchShown; act: Act }) {
  const t = useT();
  const text = useWatchText()(watch);
  const until = new Date(watch.until).toLocaleDateString(t.time.locale, { day: 'numeric', month: 'short' });
  const run = (name: string) => act(command(name, { task_id: task.id }));
  return (
    <div className="watch-fact">
      <Text hasTabularNumbers>{watch.ended ? text : `${text} · ${t.pulls.watchUntil(until)}`}</Text>
      {!watch.ended && watch.green && <Text type="supporting" color="accent">{t.pulls.watchGreen}</Text>}
      {watch.handed.length > 0 && (
        <div className="watch-handed">
          <Text type="label">{t.pulls.watchHanded}</Text>
          {watch.handed.map((one) => <Text key={one.key} type="supporting" wordBreak="break-word">{`${one.title}: ${one.handed}${one.tried.length ? ` (${one.tried.join('; ')})` : ''}`}</Text>)}
        </div>
      )}
      {!watch.ended && (
        <span className="watch-acts">
          {watch.waits_for_word && <Button size="sm" variant="primary" label={t.pulls.watchAllow} tooltip={t.pulls.watchAllowHint} onClick={() => run('pull.watch_allow')} />}
          {watch.handed.length > 0 && <Button size="sm" variant="secondary" label={t.pulls.watchGiveBack} tooltip={t.pulls.watchGiveBackHint} onClick={() => run('pull.watch_give_back')} />}
          <Button size="sm" variant="ghost" label={t.pulls.watchStop} onClick={() => run('pull.watch_stop')} />
        </span>
      )}
    </div>
  );
}
