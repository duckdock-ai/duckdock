import { Button } from '@astryxdesign/core/Button';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Text } from '@astryxdesign/core/Text';
import { dollarsText } from '../../../server/src/shapes/budget.shared';
import { command, type LeadGoal, type State } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { showView } from '../platform/route';

export const projectGoals = (state: State, projectId: string, me: string | null): LeadGoal[] =>
  (state.goals ?? []).filter((goal) => goal.project_id === projectId && (me === null || goal.person_id === me || !goal.person_id));

const timeOf = (t: Dict, at: number) => new Date(at).toLocaleTimeString(t.time.locale, { hour: '2-digit', minute: '2-digit' });
const spentOf = (t: Dict, goal: LeadGoal) => (goal.budget > 0 ? t.leadGoal.spent(dollarsText(goal.spent), dollarsText(goal.budget)) : t.leadGoal.spentOnly(dollarsText(goal.spent)));
const shortSpent = (goal: LeadGoal) => (goal.budget > 0 ? `${dollarsText(goal.spent)} / ${dollarsText(goal.budget)}` : dollarsText(goal.spent));
const fullOf = (t: Dict, goal: LeadGoal) => [goal.until ? t.leadGoal.until(timeOf(t, goal.until)) : '', spentOf(t, goal)].filter(Boolean).join(' · ');
export const metaOf = (t: Dict, goal: LeadGoal) => [goal.until ? timeOf(t, goal.until) : '', shortSpent(goal)].filter(Boolean).join(' · ');

export function StopGoal({ goal, notify }: { goal: LeadGoal; notify: (m: string) => void }) {
  const t = useT();
  const stop = () => command('goal.stop', { id: goal.id }).then(() => notify(t.leadGoal.stopped), (e: Error) => notify(e.message));
  return <Button size="sm" variant="secondary" label={t.leadGoal.stop} tooltip={t.leadGoal.stopHint} clickAction={stop} />;
}

export function GoalStrip({ goals, notify }: { goals: LeadGoal[]; notify: (m: string) => void }) {
  const t = useT();
  const [goal] = goals;
  if (!goal) return null;
  return (
    <div className="chat-goal">
      <button type="button" className="chat-goal-open" title={`${t.leadGoal.label}: ${goal.text}\n${fullOf(t, goal)}`} onClick={() => showView('state')}>
        <NavIcon name="autonomous" />
        <span className="chat-goal-text"><Text weight="medium" maxLines={1}>{goal.text}</Text></span>
        <Text type="supporting" color="secondary" hasTabularNumbers maxLines={1}>{metaOf(t, goal)}</Text>
      </button>
      <StopGoal goal={goal} notify={notify} />
    </div>
  );
}

export function GoalCard({ goal, notify }: { goal: LeadGoal; notify: (m: string) => void }) {
  const t = useT();
  const words = t.leadGoal;
  return (
    <section className="state-goal" aria-label={words.title}>
      <header>
        <span className="state-goal-head">
          <Text type="supporting" color="secondary">{words.title}</Text>
          <Text size="lg" weight="semibold" maxLines={3}>{goal.text}</Text>
        </span>
        <StopGoal goal={goal} notify={notify} />
      </header>
      <div className="state-goal-facts">
        {goal.until !== null && <span><Text type="supporting" color="secondary">{words.deadline}</Text><Text hasTabularNumbers>{timeOf(t, goal.until)}</Text></span>}
        <span><Text type="supporting" color="secondary">{words.budget}</Text><Text hasTabularNumbers>{spentOf(t, goal)}</Text></span>
        <span><Text type="supporting" color="secondary">{words.left}</Text><Text hasTabularNumbers>{goal.left}</Text></span>
      </div>
      {goal.budget > 0 && <ProgressBar label={words.budget} isLabelHidden value={Math.min(goal.spent, goal.budget)} max={goal.budget} variant={goal.spent >= goal.budget ? 'error' : 'accent'} />}
      <Text type="supporting" color="secondary">{words.hint}</Text>
    </section>
  );
}
