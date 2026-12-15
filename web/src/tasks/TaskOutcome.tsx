import { useEffect, useState } from 'react';
import { Text } from '@astryxdesign/core/Text';
import type { TaskScore } from '../../../server/src/shapes/score.shared';
import { api, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { outcomeText } from '../platform/ScoreRows';

export function TaskOutcome({ task }: { task: Task }) {
  const t = useT();
  const [score, setScore] = useState<TaskScore | null>(null);
  useEffect(() => { api<{ score: TaskScore | null }>(`/tasks/${task.id}/spend`).then((got) => setScore(got.score)).catch(() => setScore(null)); }, [task.id, task.status, task.updated]);
  if (!score) return null;
  return <div className="prop"><dt>{t.score.prop}</dt><dd><Text hasTabularNumbers>{outcomeText(t, score)}</Text></dd></div>;
}
