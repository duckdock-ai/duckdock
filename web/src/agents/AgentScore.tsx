import { useEffect, useState } from 'react';
import type { ScoreGroup, ScoreSum } from '../../../server/src/shapes/score.shared';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';
import { SettingGroup } from '../platform/SettingRows';
import { ScoreGroupRows, ScoreSumRows } from '../platform/ScoreRows';

interface AgentScoreShown { days: number; score: ScoreSum; by_project: ScoreGroup[]; by_model: ScoreGroup[] }
const SEVERAL = 2;

export function AgentScore({ agentId }: { agentId: string }) {
  const t = useT();
  const [shown, setShown] = useState<AgentScoreShown | null>(null);
  useEffect(() => { api<AgentScoreShown>(`/agents/${agentId}/spend`).then(setShown).catch(() => setShown(null)); }, [agentId]);
  if (!shown?.score.tasks) return null;
  return (
    <>
      <SettingGroup title={t.score.agentTitle(shown.days)} hint={t.score.agentHint}><ScoreSumRows sum={shown.score} /></SettingGroup>
      {shown.by_project.length >= SEVERAL && <ScoreGroupRows title={t.score.byProject} groups={shown.by_project} />}
      {shown.by_model.length >= SEVERAL && <ScoreGroupRows title={t.score.byModel} groups={shown.by_model} />}
    </>
  );
}
