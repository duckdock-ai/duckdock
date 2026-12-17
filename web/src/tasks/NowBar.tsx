import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { elapsed, taskRoute, type State, type Task } from '../platform/api';
import { useNow } from '../platform/clock';
import { useT } from '../platform/i18n';

const NOW_TICK_MS = 5000;

export function NowBar({ task, state }: { task: Task; state: State }) {
  const t = useT();
  const now = Math.max(useNow(NOW_TICK_MS), task.heartbeat ?? 0);
  const { pipeline, stage, agent } = taskRoute(task, state);
  const who = agent?.name ?? t.common.working;
  const line = pipeline && stage ? t.task.nowWorking(who, stage.name) : t.task.nowWorkingAlone(who);
  return (
    <div className="review-bar now-bar" role="status">
      <StatusDot variant="warning" isPulsing label={t.common.working} />
      <div className="review-bar-text">
        <Text weight="medium">{line}</Text>
        <Text type="supporting" color="secondary">{[task.activity || t.common.workingNow, task.run_started ? elapsed(task.run_started, now, t) : ''].filter(Boolean).join(' · ')}</Text>
      </div>
    </div>
  );
}
