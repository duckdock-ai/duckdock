import { Text } from '@astryxdesign/core/Text';
import type { ScoreGroup, ScoreSum, TaskScore } from '../../../server/src/shapes/score.shared';
import { SettingGroup, SettingRow } from './SettingRows';
import { useT, type Dict } from './i18n';
import { tokensCount } from './PulseNote';

const HOURS_IN_DAY = 24;
const TENTHS = 10;
const NONE = '—';

export const hoursOf = (t: Dict, hours: number | null): string => {
  if (hours === null) return NONE;
  return hours < HOURS_IN_DAY ? t.week.hours(Math.max(1, Math.round(hours))) : t.week.days(Math.round((hours / HOURS_IN_DAY) * TENTHS) / TENTHS);
};
const costOf = (t: Dict, tokens: number | null): string => (tokens === null ? NONE : tokensCount(t, tokens));
const shareOf = (sum: ScoreSum): string => (sum.first_time_share === null ? NONE : `${sum.first_time_share}%`);

export function outcomeText(t: Dict, score: TaskScore): string {
  return [
    t.score.outcomes[score.outcome] ?? score.outcome,
    score.returns > 0 ? t.score.returns(score.returns) : '',
    score.overridden ? t.score.overridden : '',
    score.landed ? t.score.landed : '',
    score.checks_failed > 0 ? t.score.checksFailed(score.checks_failed) : '',
    score.holds > 0 ? t.score.holds(score.holds) : '',
    costOf(t, score.weighted),
    hoursOf(t, score.hours),
  ].filter(Boolean).join(' · ');
}

export function ScoreSumRows({ sum }: { sum: ScoreSum }) {
  const t = useT();
  const words = t.score;
  const value = (text: string) => <Text hasTabularNumbers>{text}</Text>;
  return (
    <>
      <SettingRow label={words.firstTime}>{value(sum.first_time_share === null ? NONE : words.share(sum.first_time_share, sum.first_time, sum.tasks))}</SettingRow>
      <SettingRow label={words.avgReturns}>{value(sum.avg_returns === null ? NONE : String(sum.avg_returns))}</SettingRow>
      <SettingRow label={words.perAccepted} hint={words.perAcceptedHint}>{value(costOf(t, sum.cost_per_accepted))}</SettingRow>
      <SettingRow label={words.ended}>{value(words.endedValue(sum.failed, sum.undone, sum.returned))}</SettingRow>
      <SettingRow label={words.time} hint={t.week.median}>{value(hoursOf(t, sum.median_hours))}</SettingRow>
    </>
  );
}

export function ScoreGroupRows({ title, groups, unnamed = NONE }: { title: string; groups: ScoreGroup[]; unnamed?: string }) {
  const t = useT();
  if (!groups.length) return null;
  return (
    <SettingGroup title={title}>
      {groups.map((g) => (
        <SettingRow key={g.name} label={g.name || unnamed} hint={t.score.tasks(g.tasks)}>
          <Text hasTabularNumbers>{t.score.groupValue(shareOf(g), g.avg_returns === null ? NONE : String(g.avg_returns), costOf(t, g.cost_per_accepted))}</Text>
        </SettingRow>
      ))}
    </SettingGroup>
  );
}
